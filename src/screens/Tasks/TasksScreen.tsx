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

import { ERRAND_KINDS, listTasks, stopTask, Task, TaskKind, TaskScope, TaskStatus, TimelineEntry } from '../../api/tasksApi';
import { useAuth } from '../../auth/AuthContext';
import { SayItBox } from '../../components/SayIt';
import { openChatWithDraft } from '../../navigation/deepLinks';
import { parseServerDate } from '../../utils/serverTime';
import { pageTitleStyle } from '../../theme';

const ICONS: Record<TaskKind, keyof typeof MaterialCommunityIcons.glyphMap> = {
  errand: 'robot-outline',
  plan: 'clipboard-text-outline',
  schedule: 'calendar-clock',
  watch: 'eye-outline',
  goal: 'bullseye-arrow',
};

// Stop's confirm, per kind: what it does, in words, and that it can't be undone.
const STOP: Record<TaskKind, { title: string; action: string; body: string }> = {
  errand: { title: 'Stop this errand?', action: 'Stop errand', body: 'Jarvis stops where it is. Steps it already did stay done.' },
  plan: { title: 'Discard this plan?', action: 'Discard plan', body: 'The plan is thrown away and nothing in it runs.' },
  schedule: { title: 'Cancel this scheduled errand?', action: 'Cancel it', body: "It won't run again. To have it again, ask Jarvis." },
  watch: { title: 'Stop this watch?', action: 'Stop watching', body: "Jarvis stops checking and won't alert you about it again." },
  goal: { title: 'Stop this goal?', action: 'Stop goal', body: "Jarvis stops working on it and won't message you about it again." },
};

// A standing task's Stop also drops what was approved for it (as on the web).
const STANDING_STOP_BODY = "It won't run again, and what you approved for it is forgotten. To have it again, ask Jarvis.";

// How each line of a goal's timeline starts; the member's own words read as "You said" in their
// list and with their name in the household's (as on the web).
const timelineWho = (kind: TimelineEntry['kind'], owner: string): string => {
  switch (kind) {
    case 'member':
      return owner ? `${owner} said` : 'You said';
    case 'ask':
      return 'Jarvis asked';
    case 'update':
      return 'Jarvis told you';
    case 'errand':
      return 'Started an errand';
    case 'watch':
      return 'Set a watch';
    case 'result':
      return 'Result';
    case 'end':
      return 'Ended';
    case 'week':
      return 'Weekly summary';
    default:
      return 'Jarvis noted';
  }
};

const when = (iso: string) => parseServerDate(iso)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

const GROUPS: { title: string; statuses: TaskStatus[] }[] = [
  { title: 'Now', statuses: ['waiting', 'active', 'paused'] },
  { title: 'Scheduled', statuses: ['scheduled'] },
  { title: 'Done this week', statuses: ['done'] },
];

/**
 * "Jobs Jarvis does on its own" (ALWAYS-ON.md G3, "Yours; admins all"; jarvis-server
 * docs/SIMPLE-SETUP.md): scheduled errands, watches and goals, and those that finished this week.
 * Errands in Jarvis's browser and plans are on the Errands screen, unless a goal here started them:
 * a goal's errands, plans and watches are listed under it, with its timeline behind a toggle.
 * The box drafts a new job in chat. Stop asks first; Edit opens the chat with a message naming the
 * task, and Jarvis makes the change.
 */
const TasksScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId;
  const [scope, setScope] = useState<TaskScope>('mine');
  const [openTimelines, setOpenTimelines] = useState<Record<string, boolean>>({});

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
    Alert.alert(c.title, `${t.title}\n\n${t.standing ? STANDING_STOP_BODY : c.body}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: c.action, style: 'destructive', onPress: () => stop.mutate(t) },
    ]);
  };

  const edit = (t: Task) => {
    openChatWithDraft(t.edit_prompt!);
    navigation.navigate('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  };

  const all = q.data?.tasks ?? [];
  // A goal's errands, plans and watches are listed under it, when the goal is in the list.
  const goalIds = new Set(all.filter((t) => t.kind === 'goal').map((t) => t.id));
  const kids = new Map<string, Task[]>();
  for (const t of all) {
    if (t.goal_id && goalIds.has(t.goal_id)) kids.set(t.goal_id, [...(kids.get(t.goal_id) ?? []), t]);
  }
  // Errands and plans are the Errands screen's; one a listed goal started stays under that goal.
  const tasks = all.filter((t) => !(t.goal_id && goalIds.has(t.goal_id)) && !ERRAND_KINDS.includes(t.kind));
  const sections = GROUPS.map((g) => ({
    title: g.title,
    data: tasks.filter((t) => g.statuses.includes(t.status)),
  })).filter((s) => s.data.length > 0);

  const owner = (t: Task) => (scope === 'household' ? t.owner : '');

  const renderTask = ({ item }: { item: Task }) => renderRow(item, false);

  // A row; nested (under its goal) it is tighter, has no divider and names no owner.
  const renderRow = (t: Task, nested: boolean): React.ReactElement => {
    const done = t.status === 'done' ? when(t.updated_at) : '';
    const detail = [t.detail, done, !nested && owner(t) ? `for ${owner(t)}` : '']
      .filter(Boolean)
      .join(' · ');
    const stopping = stop.isPending && stop.variables?.id === t.id;
    const children = t.kind === 'goal' ? (kids.get(t.id) ?? []) : [];
    const needsYou = t.status === 'waiting' || children.some((k) => k.status === 'waiting');
    const timeline = t.kind === 'goal' ? (t.timeline ?? []) : [];
    const open = !!openTimelines[t.id];
    return (
      <View
        key={`${t.kind}:${t.id}`}
        testID={`task-${t.kind}-${t.id}`}
        style={nested ? styles.nestedRow : [styles.row, { borderBottomColor: theme.colors.outlineVariant }]}
      >
        <MaterialCommunityIcons name={ICONS[t.kind] ?? 'robot-outline'} size={nested ? 18 : 20} color={theme.colors.onSurfaceVariant} style={styles.icon} />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text variant={nested ? 'bodyMedium' : 'titleSmall'} style={styles.title}>
              {t.title}
            </Text>
            {/* The detail says the rest; only a task waiting on the member (or a goal with one) earns a chip. */}
            {needsYou && (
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
          {children.length > 0 && (
            <View testID={`goal-children-${t.id}`} accessibilityLabel={`Started for ${t.title}`} style={[styles.nested, { borderLeftColor: theme.colors.outlineVariant }]}>
              {children.map((k) => renderRow(k, true))}
            </View>
          )}
          {timeline.length > 0 && (
            <>
              <Button
                mode="text"
                compact
                icon={open ? 'chevron-up' : 'chevron-down'}
                style={styles.toggle}
                onPress={() => setOpenTimelines((o) => ({ ...o, [t.id]: !o[t.id] }))}
                accessibilityState={{ expanded: open }}
                testID={`goal-timeline-toggle-${t.id}`}
              >
                {open ? 'Hide timeline' : 'Show timeline'}
              </Button>
              {open && (
                <View testID={`goal-timeline-${t.id}`} accessibilityLabel={`Timeline of ${t.title}`} style={[styles.nested, { borderLeftColor: theme.colors.outlineVariant }]}>
                  {timeline.map((e, i) => (
                    <View key={`${e.at}:${i}`} style={styles.timelineLine}>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {timelineWho(e.kind, owner(t))} · {when(e.at)}
                      </Text>
                      <Text variant="bodyMedium">{e.text}</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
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
          Couldn't load your jobs.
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
        <Appbar.Content title="Jobs Jarvis does on its own" titleStyle={pageTitleStyle(theme)} />
      </Appbar.Header>
      <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
        Ongoing jobs that Jarvis keeps an eye on for you, and checks in when something needs you.
      </Text>
      <SayItBox
        testID="tasks-say-it"
        style={styles.box}
        label="Give Jarvis a job"
        action="Start"
        lead="Keep an eye on this for me: "
        hint="Jarvis tells you what it will check and how often, and asks before it does anything new."
        example="Every Sunday, check the school emails for permission slips"
      />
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
  intro: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  box: { marginHorizontal: 16, marginBottom: 0 },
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
  // A goal's children and timeline: indented under its text behind a hairline, not a nested card.
  nested: { marginTop: 8, paddingLeft: 12, borderLeftWidth: StyleSheet.hairlineWidth },
  nestedRow: { flexDirection: 'row', paddingVertical: 8 },
  toggle: { alignSelf: 'flex-start', marginTop: 4, marginLeft: -8 },
  timelineLine: { paddingVertical: 4 },
});

export default TasksScreen;
