import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Card, IconButton, Menu, Switch, Text, TouchableRipple, useTheme } from 'react-native-paper';

import {
  DataRecord,
  deleteRecord,
  listCommands,
  listNodes,
  listRecords,
  NodeSummary,
  updateRecord,
} from '../../api/commandDataApi';
import { useAuth } from '../../auth/AuthContext';
import { SayIt } from '../../components/SayIt';
import { useNodeKinds } from '../../hooks/useNodeKinds';
import { pageTitleStyle } from '../../theme';

/** The node's alarm command (jarvis-server internal/agent/builtins/defs/alarm.browser.json). */
const ALARM = 'alarm';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "06:30" as "6:30". */
export const timeText = (t: string) => t.replace(/^0(\d)/, '$1');

/**
 * An alarm's days as words. The node stores them as day names ("mon,tue"), and reads
 * "weekdays", "weekends" and "daily" too (jarvis-server internal/agent/alarms ParseDays); empty
 * rings once.
 */
export const daysText = (s: string) => {
  const set = new Set<number>();
  for (const w of s.toLowerCase().split(/[\s,;]+/).filter(Boolean)) {
    if (w === 'weekdays') [1, 2, 3, 4, 5].forEach((d) => set.add(d));
    else if (w === 'weekends') [0, 6].forEach((d) => set.add(d));
    else if (['daily', 'everyday', 'every', 'day'].includes(w)) DAY_NAMES.forEach((_, d) => set.add(d));
    else {
      const i = DAY_NAMES.findIndex((n) => w.length >= 3 && w.startsWith(n));
      if (i >= 0) set.add(i);
    }
  }
  const days = [...set].sort();
  const key = days.join(',');
  if (days.length === 0) return 'Once';
  if (key === '1,2,3,4,5') return 'Weekdays';
  if (key === '0,6') return 'Weekends';
  if (days.length === 7) return 'Every day';
  if (days.length === 1) return FULL_DAYS[days[0]];
  return days.map((d) => FULL_DAYS[d].slice(0, 3)).join(', ');
};

interface Speaker {
  node: NodeSummary;
  /** Has the alarm command; false for a speaker that answered without it. */
  alarms: boolean;
  /** Didn't answer: its alarms aren't in the list. */
  failed: boolean;
  records: DataRecord[];
}

/** Every speaker's alarms, each asked on its own so one that is offline doesn't blank the rest. */
const loadSpeakers = async (): Promise<Speaker[]> => {
  const nodes = await listNodes();
  const results = await Promise.allSettled(
    nodes.map(async (node) => {
      const commands = await listCommands(node.node_id);
      if (!commands.some((c) => c.command_name === ALARM)) return { node, alarms: false, failed: false, records: [] };
      const { records } = await listRecords(node.node_id, ALARM);
      return { node, alarms: true, failed: false, records };
    }),
  );
  return results.map((r, i) =>
    r.status === 'fulfilled' ? r.value : { node: nodes[i], alarms: false, failed: true, records: [] },
  );
};

interface Row {
  nodeId: string;
  record: DataRecord;
  time: string;
  enabled: boolean;
}

/**
 * AlarmsScreen is the Alarms board (jarvis-server docs/SIMPLE-SETUP.md, the PhoneAlarm mockup):
 * one list of the alarms on every speaker, sorted by time. Each speaker keeps its own alarms as
 * command data (ALARMS.md D3), so the list, the switch, + New, edit and delete all go through the
 * command-data routes of that speaker; edit and new open the record form.
 */
const AlarmsScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId;
  const [picking, setPicking] = useState(false);

  const q = useQuery({ queryKey: ['alarms', hh], queryFn: loadSpeakers, enabled: !!hh });
  const speakers = q.data ?? [];
  const kinds = useNodeKinds(hh, speakers.map((s) => s.node.node_id));

  const { refetch } = q;
  // Back from the form: show what was saved.
  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch]),
  );

  const speakerName = (node: NodeSummary) =>
    kinds[node.node_id]?.name || (node.room ? `${node.room} speaker` : 'Speaker');

  const rows: Row[] = speakers
    .flatMap((s) =>
      s.records.map((record) => ({
        nodeId: s.node.node_id,
        record,
        time: String(record.data.time ?? ''),
        enabled: record.data.enabled !== false,
      })),
    )
    .sort((a, b) => a.time.localeCompare(b.time) || a.nodeId.localeCompare(b.nodeId));
  const byId = new Map(speakers.map((s) => [s.node.node_id, s.node]));
  const canSet = speakers.filter((s) => s.alarms);
  const failed = speakers.filter((s) => s.failed);

  const toggle = useMutation({
    mutationFn: (v: { nodeId: string; key: string; enabled: boolean }) =>
      updateRecord(v.nodeId, ALARM, v.key, { enabled: v.enabled }),
    onError: () => Alert.alert("Couldn't change the alarm", "The speaker didn't answer. Try again in a moment."),
    onSettled: () => qc.invalidateQueries({ queryKey: ['alarms', hh] }),
  });

  const setEnabled = (nodeId: string, record: DataRecord, enabled: boolean) => {
    qc.setQueryData<Speaker[]>(['alarms', hh], (prev) =>
      prev?.map((s) =>
        s.node.node_id !== nodeId
          ? s
          : { ...s, records: s.records.map((r) => (r.key === record.key ? { ...r, data: { ...r.data, enabled } } : r)) },
      ),
    );
    toggle.mutate({ nodeId, key: record.key, enabled });
  };

  const remove = useMutation({
    mutationFn: (v: { nodeId: string; key: string }) => deleteRecord(v.nodeId, ALARM, v.key),
    onError: () => Alert.alert("Couldn't delete the alarm", "The speaker didn't answer. Try again in a moment."),
    onSettled: () => qc.invalidateQueries({ queryKey: ['alarms', hh] }),
  });

  const confirmDelete = (row: Row, where: string) =>
    Alert.alert('Delete this alarm?', `${timeText(row.time)} on ${where}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete alarm', style: 'destructive', onPress: () => remove.mutate({ nodeId: row.nodeId, key: row.record.key }) },
    ]);

  const openNew = (nodeId: string) => {
    setPicking(false);
    navigation.navigate('CommandData', {
      screen: 'DataBrowserEdit',
      params: { nodeId, commandName: ALARM, title: 'New alarm' },
    });
  };
  const onNew = () => {
    if (canSet.length === 1) openNew(canSet[0].node.node_id);
    else setPicking(true);
  };

  const row = (r: Row, i: number) => {
    const node = byId.get(r.nodeId);
    const where = node ? speakerName(node) : 'Speaker';
    const label = String(r.record.data.label ?? '').trim();
    const skip = String(r.record.data.skip_date ?? '').trim();
    const briefing = r.record.data.then_briefing === true && 'then the morning briefing';
    const line = [label, daysText(String(r.record.data.days ?? '')), where, briefing].filter(Boolean).join(' · ');
    const id = `${r.nodeId}-${r.record.key}`;
    return (
      <TouchableRipple
        key={id}
        testID={`alarm-${id}`}
        accessibilityRole="button"
        accessibilityLabel={`${timeText(r.time)}, ${line}. Edit`}
        onPress={() =>
          navigation.navigate('CommandData', {
            screen: 'DataBrowserEdit',
            params: { nodeId: r.nodeId, commandName: ALARM, recordKey: r.record.key, title: 'Edit alarm' },
          })
        }
        style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.outlineVariant }]}
      >
        <View style={styles.rowInner}>
          <View style={styles.flex}>
            <Text variant="headlineMedium" style={[styles.time, !r.enabled && { color: theme.colors.onSurfaceVariant }]}>
              {timeText(r.time)}
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>{line}</Text>
            {!!skip && (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>Skipping {skip}</Text>
            )}
          </View>
          <IconButton
            icon="trash-can-outline"
            size={20}
            iconColor={theme.colors.onSurfaceVariant}
            testID={`alarm-delete-${id}`}
            accessibilityLabel={`Delete the ${timeText(r.time)} alarm`}
            onPress={() => confirmDelete(r, where)}
          />
          <Switch
            value={r.enabled}
            testID={`alarm-switch-${id}`}
            accessibilityLabel={`${timeText(r.time)} alarm on`}
            onValueChange={(v) => setEnabled(r.nodeId, r.record, v)}
          />
        </View>
      </TouchableRipple>
    );
  };

  let body: React.ReactNode;
  if (q.isLoading) {
    body = <ActivityIndicator style={styles.spinner} />;
  } else if (q.isError) {
    body = (
      <Text variant="bodyMedium" style={[styles.note, { color: theme.colors.error }]}>
        Couldn't load your speakers. Pull down to try again.
      </Text>
    );
  } else if (rows.length === 0) {
    // With every speaker unreachable, their lines below say it all: "No alarms yet" would be a guess.
    const none = canSet.length > 0 ? 'No alarms yet.' : failed.length === 0 ? 'None of your speakers can set alarms yet.' : null;
    body = none && (
      <Text variant="bodyMedium" style={[styles.note, { color: theme.colors.onSurfaceVariant }]}>{none}</Text>
    );
  } else {
    body = (
      <Card mode="outlined" style={styles.card}>
        <View style={styles.cardInner}>{rows.map(row)}</View>
      </Card>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]} testID="alarms-screen">
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Alarms" titleStyle={pageTitleStyle(theme)} />
        <Menu
          visible={picking}
          onDismiss={() => setPicking(false)}
          anchor={
            <Button mode="contained" onPress={onNew} disabled={canSet.length === 0} style={styles.new} testID="alarms-new">
              + New
            </Button>
          }
        >
          <Text variant="labelMedium" style={[styles.menuTitle, { color: theme.colors.onSurfaceVariant }]}>On which speaker?</Text>
          {canSet.map((s) => (
            <Menu.Item key={s.node.node_id} testID={`alarms-new-${s.node.node_id}`} title={speakerName(s.node)}
              onPress={() => openNew(s.node.node_id)} />
          ))}
        </Menu>
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        {body}
        {failed.map((s) => (
          <Text key={s.node.node_id} variant="bodySmall" style={[styles.failed, { color: theme.colors.onSurfaceVariant }]}>
            Couldn't reach {speakerName(s.node)}. Its alarms aren't shown.
          </Text>
        ))}
        <Card mode="outlined" style={styles.card}>
          <Card.Content>
            <SayIt testID="alarms-say-it" example="Wake me up at 6:30 on weekdays" />
          </Card.Content>
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingTop: 16, paddingBottom: 48, gap: 12 },
  flex: { flex: 1 },
  spinner: { marginTop: 24 },
  note: { paddingHorizontal: 16 },
  failed: { paddingHorizontal: 16 },
  card: { marginHorizontal: 16 },
  cardInner: { paddingHorizontal: 16 },
  row: { paddingVertical: 12 },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { fontWeight: '600' },
  new: { marginRight: 8 },
  menuTitle: { paddingHorizontal: 16, paddingVertical: 8 },
});

export default AlarmsScreen;
