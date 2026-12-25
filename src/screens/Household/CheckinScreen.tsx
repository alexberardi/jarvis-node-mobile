import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Card, Divider, HelperText, IconButton, List, Switch, Text, useTheme } from 'react-native-paper';

import { getCheckin, getCheckinDigest, putCheckin, type Checkin, type CheckinDigestItem } from '../../api/checkinApi';
import { useAuth } from '../../auth/AuthContext';
import { AdvancedSection } from '../../components/AdvancedSection';
import ScreenAdvanced from '../../components/ScreenAdvanced';

/** The sources a member can switch on, by the item kind their package reports. */
const SOURCES = [
  { kind: 'email', label: 'Email', description: 'Unread mail in your inbox.' },
  { kind: 'event', label: 'Calendar', description: 'Your events today and tomorrow.' },
  { kind: 'connector', label: 'Other apps', description: 'What changed in the apps you set to “Use in check-in”.' },
];

/** hourLabel is 7 → "7 AM", 0 and 24 → "midnight". */
export const hourLabel = (h: number): string => {
  if (h === 0 || h === 24) return 'midnight';
  if (h === 12) return 'noon';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
};

/** greeting is "Good morning, Jordan" from the hour and the first word of the name. */
export const greeting = (now: Date, name?: string | null): string => {
  const h = now.getHours();
  const part = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Good ${part}, ${first}` : `Good ${part}`;
};

/** The line under an item's title: who it's from, why it matters, a draft, a reminder. */
const itemDetail = (it: CheckinDigestItem): string =>
  [
    it.sender && `From ${it.sender}`,
    it.why,
    it.drafted && 'Jarvis drafted a reply',
    it.remind_at &&
      `Reminder ${new Date(it.remind_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`,
  ]
    .filter(Boolean)
    .join(' · ');

const detailOf = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? fallback;

/**
 * CheckinScreen is the member's own check-in (jarvis-server ALWAYS-ON.md G1), as the web's
 * Household page has it: which sources Jarvis reads every hour inside their hours. A source this
 * screen doesn't know (set some other way) is kept when saving.
 */
const CheckinScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const key = ['checkin', hh];
  const q = useQuery({ queryKey: key, queryFn: () => getCheckin(hh), enabled: !!hh });
  const digest = useQuery({ queryKey: ['checkin-digest', hh], queryFn: () => getCheckinDigest(hh), enabled: !!hh });
  // null: a server without the digest yet, shown like an empty one.
  const d = digest.data ?? { needs_you: [], good_to_know: [], filed: 0 };
  const nothing = !d.needs_you.length && !d.good_to_know.length && !d.filed;
  const [edited, setEdited] = useState<Checkin | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const draft = edited ?? q.data ?? null;
  const edit = (f: (c: Checkin) => Checkin) => {
    setSaved('');
    setEdited((d) => {
      const base = d ?? q.data;
      return base ? f(base) : d;
    });
  };
  const toggle = (kind: string, v: boolean) =>
    edit((d) => ({ ...d, sources: v ? [...d.sources.filter((s) => s !== kind), kind] : d.sources.filter((s) => s !== kind) }));
  const hours = (field: 'start_hour' | 'end_hour', by: number) => edit((d) => ({ ...d, [field]: d[field] + by }));
  const badHours = !!draft && draft.start_hour >= draft.end_hour;
  const dirty =
    !!draft &&
    !!q.data &&
    (draft.start_hour !== q.data.start_hour ||
      draft.end_hour !== q.data.end_hour ||
      [...draft.sources].sort().join() !== [...q.data.sources].sort().join());

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const out = await putCheckin(hh, draft);
      qc.setQueryData(key, out);
      setEdited(null);
      setSaved(out.sources.length ? 'Check-in saved.' : 'Check-in off.');
    } catch (err) {
      setError(detailOf(err, "Couldn't save the check-in."));
    } finally {
      setSaving(false);
    }
  };

  const stepper = (label: string, field: 'start_hour' | 'end_hour', min: number, max: number) => (
    <View style={styles.row}>
      <Text variant="bodyLarge" style={styles.flex}>{label}</Text>
      <IconButton
        icon="minus"
        accessibilityLabel={`${label} earlier`}
        testID={`checkin-${field}-down`}
        disabled={saving || !draft || draft[field] <= min}
        onPress={() => hours(field, -1)}
      />
      <Text variant="bodyLarge" style={styles.hour} testID={`checkin-${field}`}>{draft ? hourLabel(draft[field]) : ''}</Text>
      <IconButton
        icon="plus"
        accessibilityLabel={`${label} later`}
        testID={`checkin-${field}-up`}
        disabled={saving || !draft || draft[field] >= max}
        onPress={() => hours(field, 1)}
      />
    </View>
  );

  const group = (title: string, testID: string, items: CheckinDigestItem[], filed = 0) =>
    (items.length > 0 || filed > 0) && (
      <Card mode="outlined" style={styles.card} testID={testID}>
        <Card.Title title={title} />
        {items.map((it, i) => (
          <View key={it.id}>
            {i > 0 && <Divider />}
            <List.Item
              title={it.title}
              titleNumberOfLines={2}
              description={itemDetail(it) || undefined}
              descriptionNumberOfLines={3}
            />
          </View>
        ))}
        {filed > 0 && (
          <>
            {items.length > 0 && <Divider />}
            <List.Item testID="checkin-filed" title={`${filed} ${filed === 1 ? 'item' : 'items'} filed, nothing urgent`} />
          </>
        )}
      </Card>
    );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Check-in" />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="headlineSmall" testID="checkin-greeting">
          {greeting(new Date(), state.user?.display_name || state.user?.username)}
        </Text>
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Here's what Jarvis sorted in the last day.
        </Text>
        {digest.isLoading && <ActivityIndicator style={styles.loading} />}
        {digest.isError && (
          <View style={styles.empty} testID="checkin-digest-error">
            <Text variant="bodyMedium">{detailOf(digest.error, "Couldn't load your check-in.")}</Text>
            <Button onPress={() => digest.refetch()}>Try again</Button>
          </View>
        )}
        {digest.isSuccess && nothing && (
          <Text variant="bodyMedium" style={styles.nothing} testID="checkin-digest-empty">
            {q.data && !q.data.sources.length
              ? 'Check-in is off. Turn on what Jarvis reads under Advanced.'
              : 'Nothing new yet. Jarvis looks every hour in your hours.'}
          </Text>
        )}
        {digest.isSuccess && group('Needs you', 'checkin-needs', d.needs_you)}
        {digest.isSuccess && group('Good to know', 'checkin-good', d.good_to_know, d.filed)}
        <ScreenAdvanced id="checkin">
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Jarvis looks over what's new every hour in your hours, tells you about anything that can't wait, and sends you a
            morning brief. Only you see yours.
          </Text>
          {q.isLoading && <ActivityIndicator style={styles.loading} />}
          {q.isError && (
            <View style={styles.empty}>
              <Text variant="bodyMedium">{detailOf(q.error, "Couldn't load your check-in.")}</Text>
              <Button onPress={() => q.refetch()}>Try again</Button>
            </View>
          )}
          {draft && (
            <>
              <Card mode="outlined" style={styles.card}>
                <Card.Title title="What Jarvis reads" />
                {SOURCES.map((s, i) => (
                  <View key={s.kind}>
                    {i > 0 && <Divider />}
                    <View style={[styles.row, styles.source]}>
                      <View style={styles.flex}>
                        <Text variant="bodyLarge">{s.label}</Text>
                        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{s.description}</Text>
                      </View>
                      <Switch
                        value={draft.sources.includes(s.kind)}
                        disabled={saving}
                        accessibilityLabel={s.label}
                        testID={`checkin-source-${s.kind}`}
                        onValueChange={(v) => toggle(s.kind, v)}
                      />
                    </View>
                  </View>
                ))}
              </Card>
              <Card mode="outlined" style={styles.card}>
                <Card.Title title="Your hours" />
                <Card.Content>
                  {stepper('From', 'start_hour', 0, 23)}
                  {stepper('Until', 'end_hour', 1, 24)}
                  {badHours && <HelperText type="error" visible>Pick an end after the start.</HelperText>}
                </Card.Content>
              </Card>
              <AdvancedSection testID="checkin-advanced" description="What each source needs">
                <List.Item
                  testID="checkin-needs-email"
                  title="Email"
                  description="Needs the Email package on one of your nodes."
                  descriptionNumberOfLines={3}
                />
                <List.Item title="Calendar" description="Needs the Calendar package." descriptionNumberOfLines={3} />
                <List.Item
                  title="Other apps"
                  description="Connector tools, switched on with “Use in check-in” on each tool."
                  descriptionNumberOfLines={3}
                />
              </AdvancedSection>
              {!!error && <HelperText type="error" visible testID="checkin-error">{error}</HelperText>}
              {!!saved && <HelperText type="info" visible testID="checkin-saved">{saved}</HelperText>}
              <Button mode="contained" loading={saving} disabled={!dirty || badHours || saving} onPress={() => void save()} testID="checkin-save">
                Save
              </Button>
            </>
          )}
        </ScreenAdvanced>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  card: { marginBottom: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1, gap: 2 },
  source: { paddingHorizontal: 16, paddingVertical: 10 },
  hour: { minWidth: 80, textAlign: 'center' },
  loading: { marginTop: 32 },
  nothing: { marginVertical: 16 },
  empty: { alignItems: 'center', gap: 8, marginTop: 32, paddingHorizontal: 16 },
});

export default CheckinScreen;
