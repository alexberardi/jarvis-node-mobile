import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Card, HelperText, Switch, Text, useTheme } from 'react-native-paper';

import {
  getHouseholdSettings,
  setHouseholdSetting,
  settingErrorMessage,
  type HouseholdSettings,
} from '../api/householdSettingsApi';
import { useAuth } from '../auth/AuthContext';

/** The household switches the simple screens show, with each one's default when never set. */
export const HOUSEHOLD_SWITCHES = [
  {
    key: 'memory.enabled',
    label: 'Memory',
    help: 'Lets Jarvis remember what you ask it to, recall it later and forget it on request. Off, it neither stores nor uses memories here.',
    on: true,
  },
  {
    key: 'memory.extraction_enabled',
    label: 'Learn from conversations',
    help: 'Lets Jarvis pick up useful facts from what you say, not only what you ask it to remember. Only for speakers it recognises.',
    on: true,
    needs: 'memory.enabled',
  },
  {
    key: 'web_search.enabled',
    label: 'Web search',
    help: 'Lets Jarvis search the internet for current events, prices and news. Off, it answers only from what it knows and nothing leaves your network.',
    on: false,
  },
  {
    key: 'pantry.enabled',
    label: 'Pantry',
    help: 'Browse and install add-ons from the Pantry. On, this app, your speakers and your server contact the Pantry, which sees your IP address and what you browse and install.',
    on: false,
  },
  {
    key: 'web_scraping.allow_external',
    label: 'Outside page reader',
    help: "When research can't open a page itself, let it ask r.jina.ai to read it. That service then sees which pages your household reads.",
    on: false,
  },
  {
    key: 'goals.enabled',
    label: 'Goals',
    help: 'Lets members give Jarvis goals it works on over days or weeks, such as finding a used car, and message them when there is news.',
    on: false,
  },
  {
    key: 'proposals.enabled',
    label: 'Suggested actions',
    help: "Lets Jarvis's helpers suggest something to do, such as adding an email's event to the calendar, as a card you tap to approve.",
    on: false,
  },
  {
    key: 'errands.autonomous_enabled',
    label: 'Errand autonomy',
    help: "Lets the household's rules run background errands without asking first.",
    on: false,
  },
  {
    key: 'errands.standing_tasks',
    label: 'Standing tasks',
    help: 'Lets a member approve a repeating errand once so it runs on its own after that. Calls, payments, risky steps and messages to other people still ask.',
    on: true,
  },
  {
    key: 'watches.enabled',
    label: 'Watches',
    help: 'Lets members ask Jarvis to watch a web page, a search or a signal and tell them when it changes.',
    on: false,
  },
  {
    key: 'browser.enabled',
    label: "Jarvis's own browser",
    help: "Lets members' errands browse on the server when none of their computers can. It downloads a browser and uses more of the server's memory while browsing.",
    on: false,
  },
] as const;

export type SwitchKey = (typeof HOUSEHOLD_SWITCHES)[number]['key'];

/** The household's settings, shared by every card on a screen (one request). */
export const householdSettingsKey = (hh: string) => ['household-settings', hh];

export const useHouseholdSettings = () => {
  const { state } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const role = state.households.find((h) => h.id === hh)?.role;
  const query = useQuery({
    queryKey: householdSettingsKey(hh),
    queryFn: () => getHouseholdSettings(hh),
    enabled: !!hh,
  });
  return { hh, isAdmin: role === 'admin', query };
};

/**
 * HouseholdSwitches is one card of household switches (web `components/account/HouseholdSettings.tsx`):
 * any member sees them, only a household admin can flip them (cc enforces it). A switch the
 * server doesn't know is left out, so an older server shows fewer. `before` goes above the switches, `children` under them.
 */
const HouseholdSwitches = ({ id, title, description, keys, before, children }: {
  id: string;
  title: string;
  description?: string;
  keys: readonly SwitchKey[];
  before?: React.ReactNode;
  children?: React.ReactNode;
}) => {
  const theme = useTheme();
  const qc = useQueryClient();
  const { hh, isAdmin, query } = useHouseholdSettings();
  const data = query.data as Partial<Record<string, unknown>> | undefined;
  const write = useMutation({
    mutationFn: ({ key, value }: { key: SwitchKey; value: boolean }) =>
      setHouseholdSetting(hh, key as keyof HouseholdSettings, value as never),
    onSuccess: (_r, { key, value }) =>
      qc.setQueryData<HouseholdSettings>(householdSettingsKey(hh), (old) => (old ? { ...old, [key]: value } : old)),
  });
  const shown = keys
    .flatMap((k) => HOUSEHOLD_SWITCHES.filter((s) => s.key === k))
    .filter((s) => !data || s.key in data);

  return (
    <Card mode="outlined" style={styles.card} testID={`${id}-card`}>
      <Card.Content style={styles.content}>
        <Text variant="titleMedium">{title}</Text>
        {!!description && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{description}</Text>
        )}
        {before}
        {query.isLoading && <ActivityIndicator style={styles.loading} />}
        {query.isError && (
          <HelperText type="error" visible>{settingErrorMessage(query.error, "Couldn't load these settings.")}</HelperText>
        )}
        {query.isSuccess && shown.map((s) => {
          const value = (data?.[s.key] ?? s.on) === true;
          const blocked = 'needs' in s && data?.[s.needs] === false;
          return (
            <View key={s.key} style={styles.row}>
              <View style={styles.flex}>
                <Text variant="bodyLarge">{s.label}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {s.help} {s.on ? 'On' : 'Off'} by default.
                </Text>
              </View>
              <Switch
                value={value && !blocked}
                disabled={!isAdmin || blocked || write.isPending}
                accessibilityLabel={s.label}
                testID={`switch-${s.key}`}
                onValueChange={(v) => write.mutate({ key: s.key, value: v })}
              />
            </View>
          );
        })}
        {write.isError && (
          <HelperText type="error" visible testID={`${id}-error`}>
            {settingErrorMessage(write.error, "Couldn't save it.")}
          </HelperText>
        )}
        {query.isSuccess && !isAdmin && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID={`${id}-admin-note`}>
            Only a household admin can change these.
          </Text>
        )}
        {children}
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: 12 },
  content: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, gap: 2 },
  loading: { marginVertical: 8 },
});

export default HouseholdSwitches;
