import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Alert, SectionList, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Chip,
  SegmentedButtons,
  Text,
  useTheme,
} from 'react-native-paper';

import { listTasks, stopTask, Task, TaskKind, TaskScope, TaskStatus } from '../../api/tasksApi';
import { useAuth } from '../../auth/AuthContext';
import { openChatWithDraft } from '../../navigation/deepLinks';
import { parseServerDate } from '../../utils/serverTime';
import { pageTitleStyle } from '../../theme';

const ICONS: Record<TaskKind, keyof typeof MaterialCommunityIcons.glyphMap> = {
  errand: 'robot-outline',
  plan: 'clipboard-text-outline',
  schedule: 'calendar-clock',
  watch: 'eye-outline',
};

// Stop's confirm, per kind: what it does, in words, and that it can't be undone.
const STOP: Record<TaskKind, { title: string; action: string; body: string }> = {
  errand: { title: 'Stop this errand?', action: 'Stop errand', body: 'Jarvis stops where it is. Steps it already did stay done.' },
  plan: { title: 'Discard this plan?', action: 'Discard plan', body: 'The plan is thrown away and nothing in it runs.' },
  schedule: { title: 'Cancel this scheduled errand?', action: 'Cancel it', body: "It won't run again. To have it again, ask Jarvis." },
  watch: { title: 'Stop this watch?', action: 'Stop watching', body: "Jarvis stops checking and won't alert you about it again." },
};

const GROUPS: { title: string; statuses: TaskStatus[] }[] = [
  { title: 'Now', statuses: ['waiting', 'active', 'paused'] },
  { title: 'Scheduled', statuses: ['scheduled'] },
  { title: 'Done this week', statuses: ['done'] },
];

/**
 * What Jarvis is doing for the member (ALWAYS-ON.md G3, "Yours; admins all"): running errands,
 * plans waiting for approval, scheduled errands and watches, and those that finished this week.
 * Stop asks first; Edit opens the chat with a message naming the task, and Jarvis makes the change.
 */
const TasksScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId;
  const [scope, setScope] = useState<TaskScope>('mine');

  const q = useQuery({
    queryKey: ['tasks', hh, scope],
    queryFn: () => listTasks(hh!, scope),
    enabled: !!hh,
  });

  const stop = useMutation({
    mutationFn: (t: Task) => stopTask(hh!, t.kind, t.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', hh] }),
    onError: () => Alert.alert("Couldn't stop it", 'Check your connection and try again.'),
  });

  const confirmStop = (t: Task) => {
    const c = STOP[t.kind];
    Alert.alert(c.title, `${t.title}\n\n${c.body}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: c.action, style: 'destructive', onPress: () => stop.mutate(t) },
    ]);
  };

  const edit = (t: Task) => {
    openChatWithDraft(t.edit_prompt!);
    navigation.navigate('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  };

  const tasks = q.data?.tasks ?? [];
  const sections = GROUPS.map((g) => ({
    title: g.title,
    data: tasks.filter((t) => g.statuses.includes(t.status)),
  })).filter((s) => s.data.length > 0);

  const renderTask = ({ item: t }: { item: Task }) => {
    const done = t.status === 'done' ? parseServerDate(t.updated_at)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const detail = [t.detail, done, scope === 'household' && t.owner ? `for ${t.owner}` : '']
      .filter(Boolean)
      .join(' · ');
    const stopping = stop.isPending && stop.variables?.id === t.id;
    return (
      <View testID={`task-${t.kind}-${t.id}`} style={[styles.row, { borderBottomColor: theme.colors.outlineVariant }]}>
        <MaterialCommunityIcons name={ICONS[t.kind] ?? 'robot-outline'} size={20} color={theme.colors.onSurfaceVariant} style={styles.icon} />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text variant="titleSmall" style={styles.title}>
              {t.title}
            </Text>
            {/* The detail says the rest; only a task waiting on the member earns a chip. */}
            {t.status === 'waiting' && (
              <Chip compact style={{ backgroundColor: theme.colors.tertiaryContainer }} textStyle={styles.chipText}>
                Needs you
              </Chip>
            )}
          </View>
          {!!detail && (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {detail}
            </Text>
          )}
          {(!!t.edit_prompt || t.can_stop) && (
            <View style={styles.actions}>
              {!!t.edit_prompt && (
                <Button mode="outlined" compact icon="pencil-outline" onPress={() => edit(t)} accessibilityLabel={`Edit: ${t.title}`} testID={`task-edit-${t.id}`}>
                  Edit
                </Button>
              )}
              {t.can_stop && (
                <Button mode="outlined" compact loading={stopping} disabled={stopping} onPress={() => confirmStop(t)} accessibilityLabel={`Stop: ${t.title}`} testID={`task-stop-${t.id}`}>
                  Stop
                </Button>
              )}
            </View>
          )}
        </View>
      </View>
    );
  };

  let empty: React.ReactElement;
  if (q.isError) {
    empty = (
      <View style={styles.center}>
        <Text variant="bodyLarge" style={{ color: theme.colors.error, marginBottom: 12 }}>
          Couldn't load your tasks.
        </Text>
        <Button mode="outlined" onPress={() => q.refetch()}>
          Retry
        </Button>
      </View>
    );
  } else if (q.isLoading) {
    empty = (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  } else {
    empty = (
      <View style={styles.center}>
        <Text variant="titleMedium" style={{ marginBottom: 8 }}>
          Nothing on the go
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
          Ask Jarvis to do something later or keep an eye on something, for example “every Monday at 9, look up coffee bean deals” or “tell me when the kettle drops below $80.”
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Tasks" titleStyle={pageTitleStyle(theme)} />
      </Appbar.Header>
      {q.data?.can_see_household && (
        <SegmentedButtons
          style={styles.scope}
          value={scope}
          onValueChange={(v) => setScope(v as TaskScope)}
          buttons={[
            { value: 'mine', label: 'Mine', testID: 'tasks-scope-mine' },
            { value: 'household', label: 'Household', testID: 'tasks-scope-household' },
          ]}
        />
      )}
      <SectionList
        testID="task-list"
        sections={sections}
        keyExtractor={(t) => `${t.kind}:${t.id}`}
        renderItem={renderTask}
        renderSectionHeader={({ section }) => (
          <Text variant="titleSmall" style={[styles.section, { color: theme.colors.primary }]}>
            {section.title}
          </Text>
        )}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={sections.length === 0 ? styles.emptyList : styles.list}
        refreshing={q.isRefetching}
        onRefresh={() => q.refetch()}
        ListEmptyComponent={empty}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scope: { marginHorizontal: 16, marginTop: 8 },
  list: { paddingBottom: 48 },
  emptyList: { flexGrow: 1, justifyContent: 'center' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  section: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 4 },
  row: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { marginTop: 2, marginRight: 12 },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  title: { flexShrink: 1 },
  chipText: { fontSize: 11, marginVertical: 0 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
});

export default TasksScreen;
