import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Chip, SegmentedButtons, Surface, Text, useTheme } from 'react-native-paper';

import { ERRAND_KINDS, listTasks, stopTask, Task, TaskScope } from '../../api/tasksApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced, SayItBox } from '../../components/SayIt';
import { setPendingIntent } from '../../navigation/deepLinks';
import { pageTitleStyle } from '../../theme';
import { parseServerDate } from '../../utils/serverTime';

const STOP = {
  errand: { title: 'Stop this errand?', action: 'Stop errand', body: 'Jarvis stops where it is. Steps it already did stay done.' },
  plan: { title: 'Discard this plan?', action: 'Discard plan', body: 'The plan is thrown away and nothing in it runs.' },
};

const when = (iso: string) => parseServerDate(iso)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

/**
 * ErrandsScreen is what Jarvis does on the web for the member (jarvis-server docs/SIMPLE-SETUP.md,
 * the Errands board; the web's ErrandsPage): errands in Jarvis's own browser and plans waiting for
 * approval, from the tasks list. Take over opens the live view; Review opens the chat, where the
 * plan's card is approved; Stop asks first. The box drafts a new errand in chat. Repeating errands
 * are on Jobs (TasksScreen). Admins also get the Household tab ("Yours; admins all"): every
 * member's errands, named, with Watch.
 */
const ErrandsScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId;
  const home = state.households.find((h) => h.id === hh);
  const [scope, setScope] = useState<TaskScope>('mine');
  const household = scope === 'household';

  const q = useQuery({
    queryKey: ['tasks', hh, scope],
    queryFn: () => listTasks(hh!, scope),
    enabled: !!hh,
    // A running errand moves on, and who is watching it can change.
    refetchInterval: (query) => (query.state.data?.tasks.some((t) => t.live || t.status === 'active') ? 10_000 : false),
  });

  const stop = useMutation({
    mutationFn: (t: Task) => stopTask(hh!, t.kind, t.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', hh] }),
    onError: () => Alert.alert("Couldn't stop it", 'Check your connection and try again.'),
  });

  const stopKind = (t: Task) => STOP[t.kind === 'plan' ? 'plan' : 'errand'];
  const confirmStop = (t: Task) => {
    const c = stopKind(t);
    Alert.alert(c.title, `${t.title}\n\n${c.body}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: c.action, style: 'destructive', onPress: () => stop.mutate(t) },
    ]);
  };

  const takeOver = (t: Task) =>
    navigation.navigate('Inbox', { screen: 'LiveView', params: { workflowId: t.id, title: t.title, handOff: t.hand_off } });
  // A plan is approved on its card in the chat.
  const review = () => {
    setPendingIntent('chat');
    navigation.navigate('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  };
  const liveAction = household ? 'Watch' : 'Take over';

  const errands = (q.data?.tasks ?? []).filter((t) => ERRAND_KINDS.includes(t.kind));
  const waiting = errands.filter((t) => t.status === 'waiting');
  const going = errands.filter((t) => t.status !== 'waiting' && t.status !== 'done');
  const done = errands.filter((t) => t.status === 'done');

  const liveButton = (t: Task, contained = false) => (
    <Button mode={contained ? 'contained' : 'outlined'} compact icon="monitor-eye" onPress={() => takeOver(t)}
      accessibilityLabel={`${liveAction}: ${t.title}`} testID={`errand-live-${t.id}`}>
      {liveAction}
    </Button>
  );
  const stopButton = (t: Task, label: string) => {
    const stopping = stop.isPending && stop.variables?.id === t.id;
    return (
      <Button mode="outlined" compact loading={stopping} disabled={stopping} onPress={() => confirmStop(t)}
        accessibilityLabel={`Stop: ${t.title}`} testID={`errand-stop-${t.id}`}>
        {label}
      </Button>
    );
  };
  // The member sees which household admin is watching (G5 decision 3).
  const watching = (t: Task) =>
    t.watched_by && t.watched_by.length > 0 ? (
      <Chip compact style={{ backgroundColor: theme.colors.tertiaryContainer }} textStyle={styles.chipText} testID={`errand-watching-${t.id}`}>
        {`${t.watched_by.join(' and ')} watching`}
      </Chip>
    ) : null;

  const row = (t: Task) => {
    const detail = [household && t.owner ? `for ${t.owner}` : '', t.detail, t.status === 'done' ? when(t.updated_at) : '']
      .filter(Boolean)
      .join(' · ');
    return (
      <View key={`${t.kind}:${t.id}`} testID={`errand-${t.id}`} style={[styles.row, { borderBottomColor: theme.colors.outlineVariant }]}>
        <MaterialCommunityIcons name={t.kind === 'plan' ? 'clipboard-text-outline' : 'robot-outline'} size={20}
          color={theme.colors.onSurfaceVariant} style={styles.icon} />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text variant="titleSmall" style={styles.title}>{t.title}</Text>
            {watching(t)}
          </View>
          {!!detail && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{detail}</Text>}
          {(t.live || t.can_stop) && (
            <View style={styles.actions}>
              {t.live && liveButton(t)}
              {t.can_stop && stopButton(t, 'Stop')}
            </View>
          )}
        </View>
      </View>
    );
  };

  let body: React.ReactElement;
  if (q.isError) {
    body = (
      <View style={styles.center}>
        <Text variant="bodyLarge" style={{ color: theme.colors.error, marginBottom: 12 }}>Couldn't load your errands.</Text>
        <Button mode="outlined" onPress={() => q.refetch()}>Retry</Button>
      </View>
    );
  } else if (q.isLoading || !q.data) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  } else if (errands.length === 0) {
    body = (
      <View style={styles.center} testID="errands-empty">
        <Text variant="titleMedium" style={{ marginBottom: 8 }}>No errands right now</Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
          Send Jarvis on one above, or ask in chat. It shows up here while Jarvis works on it.
        </Text>
      </View>
    );
  } else {
    body = (
      <View testID="errand-list">
        {waiting.map((t) => (
          <Surface key={`${t.kind}:${t.id}`} elevation={0} testID={`errand-waiting-${t.id}`}
            style={[styles.waiting, { backgroundColor: theme.colors.tertiaryContainer }]}>
            <View style={styles.titleRow}>
              <Text variant="titleSmall" style={[styles.title, { color: theme.colors.onTertiaryContainer }]}>
                {`Waiting on ${household && t.owner ? t.owner : 'you'}: ${t.title}`}
              </Text>
              {watching(t)}
            </View>
            {!!(t.hand_off || t.detail) && (
              <Text variant="bodySmall" style={{ color: theme.colors.onTertiaryContainer }}>{t.hand_off || t.detail}</Text>
            )}
            <View style={styles.actions}>
              {/* Sign-ins and the like are done in the live view; a plan is approved on its card in
                  the chat, and someone else's plan in their own chat, not here. */}
              {t.live ? (
                liveButton(t, true)
              ) : household ? null : (
                <Button mode="contained" compact onPress={review} accessibilityLabel={`Review: ${t.title}`} testID={`errand-review-${t.id}`}>
                  Review
                </Button>
              )}
              {t.can_stop && stopButton(t, stopKind(t).action)}
            </View>
          </Surface>
        ))}
        {[
          { title: 'Now', rows: going },
          { title: 'Done this week', rows: done },
        ].map(
          (g) =>
            g.rows.length > 0 && (
              <View key={g.title}>
                <Text variant="titleSmall" style={[styles.section, { color: theme.colors.primary }]}>{g.title}</Text>
                {g.rows.map(row)}
              </View>
            ),
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Errands" titleStyle={pageTitleStyle(theme)} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Things Jarvis does on the web for you while you get on with your day.
        </Text>
        <SayItBox
          testID="errands-say-it"
          style={styles.box}
          label="Send Jarvis on an errand"
          action="Go"
          lead="Errand: "
          hint="Jarvis works in its own browser. It stops and asks before it signs in, buys or sends anything."
          example="Find rain boots in size 11 with good reviews"
        />
        {q.data?.can_see_household && (
          <SegmentedButtons
            style={styles.scope}
            value={scope}
            onValueChange={(v) => setScope(v as TaskScope)}
            buttons={[
              { value: 'mine', label: 'Mine', testID: 'errands-scope-mine' },
              { value: 'household', label: 'Household', testID: 'errands-scope-household' },
            ]}
          />
        )}
        {body}
        {/* The errand settings (errand autonomy) are the admins'; the web gives its superuser the same fold. */}
        {q.data?.can_see_household && home && (
          <Advanced testID="errands-advanced" summary="Browser, computer and errand settings" style={styles.box}>
            <Button mode="text" compact icon="cog-outline" style={styles.settings} testID="errands-settings"
              onPress={() => navigation.navigate('HouseholdEdit', { householdId: home.id, householdName: home.name, section: 'jarvis' })}>
              Errand settings
            </Button>
          </Advanced>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingBottom: 48 },
  intro: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  box: { marginHorizontal: 16 },
  settings: { alignSelf: 'flex-start' },
  scope: { marginHorizontal: 16, marginBottom: 4 },
  center: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 48 },
  section: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 4 },
  waiting: { marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: 12, gap: 4 },
  row: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { marginTop: 2, marginRight: 12 },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  title: { flexShrink: 1 },
  chipText: { fontSize: 11, marginVertical: 0 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
});

export default ErrandsScreen;
