import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Avatar, Button, Card, HelperText, List, Portal, Switch, Text, TextInput, useTheme } from 'react-native-paper';

import { listAccounts, lookupMailSettings, type MailSettings } from '../../api/accountsApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { Problem, SetupScreen } from '../../components/SetupScreen';
import { useAccountSignIn } from '../../hooks/useAccountSignIn';
import type { RootStackParamList } from '../../navigation/types';
import { encryptAndPushConfig } from '../../services/configPushService';
import { buildSyncPushes } from '../../services/syncPushes';
import { joinNames, snapshotQueryKey, useCredentials } from '../Household/useCredentials';

/*
 * Connect your inbox and calendar (jarvis-server docs/SIMPLE-SETUP.md, Connect 1–4), the phone's
 * twin of the web's `pages/ConnectPage.tsx`, with its wording. Google and Microsoft are one shared
 * sign-in (N1). The Google one covers only the calendar: Gmail needs Google's CASA audit, so the
 * Email add-on keeps its own Connect Gmail sign-in. Apple and other inboxes need an app password, which is only ever typed here: it is
 * sealed for the nodes on this phone (decision 2026-10-14), so these screens finish what the web
 * can only explain.
 */

type Props<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;
type Nav = Pick<NativeStackNavigationProp<RootStackParamList>, 'navigate' | 'popToTop'>;

const OPTIONS = [
  { to: 'google', mark: 'G', name: 'Google', sub: 'Google Calendar' },
  { to: 'apple', mark: 'A', name: 'Apple iCloud', sub: 'iCloud Mail and Calendar' },
  { to: 'microsoft', mark: 'M', name: 'Microsoft', sub: 'Outlook, Hotmail and Microsoft 365' },
  { to: 'other', mark: '@', name: 'Something else', sub: 'Yahoo, Proton, your work email and others' },
] as const;

type Provider = 'google' | 'microsoft' | 'apple';
const go = (navigation: Nav, to: Provider | 'other') =>
  to === 'apple' ? navigation.navigate('ConnectApple') : to === 'other' ? navigation.navigate('ConnectOther') : navigation.navigate('ConnectAccount', { provider: to });

const findAddons = (navigation: Nav) =>
  navigation.navigate('Main', { screen: 'StoreTab', params: { screen: 'StoreBrowse', params: { q: 'email' } } });

function useAccounts() {
  const hh = useAuth().state.activeHouseholdId ?? '';
  return useQuery({ queryKey: ['accounts', hh], queryFn: () => listAccounts(hh), enabled: !!hh, retry: false });
}

/** ConnectPick: where the inbox is. A connected Google or Microsoft account says so. */
export const ConnectPickScreen = ({ navigation }: Props<'ConnectPick'>) => {
  const theme = useTheme();
  const accounts = useAccounts().data ?? [];
  return (
    <SetupScreen title="Connect your inbox and calendar" intro="Where is your inbox? Microsoft connects your mail and calendar with one sign-in. Google connects your calendar; Gmail connects through the Email add-on." testID="connect-pick">
      <Card mode="outlined">
        {OPTIONS.map((o) => {
          const a = accounts.find((x) => x.provider === o.to && x.signed_in);
          return (
            <List.Item key={o.to} testID={`connect-pick-${o.to}`} title={o.name}
              description={a ? `Connected${a.email ? ` as ${a.email}` : ''}` : o.sub} descriptionNumberOfLines={2}
              left={(p) => <Avatar.Text {...p} size={36} label={o.mark} />} right={(p) => <List.Icon {...p} icon="chevron-right" />}
              onPress={() => go(navigation, o.to)} />
          );
        })}
      </Card>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        Jarvis always asks you before it sends an email or changes your calendar.
      </Text>
    </SetupScreen>
  );
};

const CALENDAR = { name: 'Calendar', sub: 'Tell you what’s on, and add events when you ask.' };
const USES = {
  microsoft: [
    { name: 'Email', sub: 'Read and sort your email, and draft replies. Asks before sending.' },
    CALENDAR,
    { name: 'Morning briefing', sub: 'Include today’s email and events in your briefing.' },
  ],
  google: [CALENDAR, { name: 'Morning briefing', sub: 'Include today’s events in your briefing.' }],
};

/** ConnectAccount is ConnectGoogle, and the same for Microsoft: one sign-in through Accounts (N1). */
export const ConnectAccountScreen = ({ navigation, route }: Props<'ConnectAccount'>) => {
  const { provider } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const list = useAccounts();
  const [error, setError] = useState('');
  const { signIn, signingIn, linkDialog } = useAccountSignIn(hh, setError, () => qc.invalidateQueries({ queryKey: ['accounts', hh] }));
  const name = provider === 'google' ? 'Google' : 'Microsoft';
  const a = list.data?.find((x) => x.provider === provider);
  const google = provider === 'google';

  let action: React.ReactNode;
  if (list.isError) {
    action = <Problem testID="connect-account-error" say={settingErrorMessage(list.error, "Couldn't check your sign-in. Check your connection and try again.")} onPress={() => void list.refetch()} />;
  } else if (!a) {
    action = <ActivityIndicator accessibilityLabel="Checking your sign-in" />;
  } else if (a.signed_in && !a.needs_more) {
    action = (
      <>
        <Card mode="outlined" testID="connect-account-connected">
          <Card.Title title={`${name} is connected`} titleVariant="titleMedium" />
          <Card.Content style={styles.gap}>
            <Text variant="bodyMedium">
              {a.email ? `Signed in as ${a.email}.` : 'You’re signed in.'}{' '}
              {a.package_scopes?.length
                ? google ? 'Jarvis can now help with your calendar.' : 'Jarvis can now help with your email and calendar.'
                : google ? 'Jarvis needs the Calendar add-on to help with it.' : 'Jarvis needs the Email and Calendar add-ons to help with them.'}
            </Text>
            {!a.package_scopes?.length && (
              <Button mode="outlined" testID="connect-account-addons" onPress={() => findAddons(navigation)}>Get them in Add-ons</Button>
            )}
          </Card.Content>
        </Card>
        <Button mode="contained" testID="connect-account-done" onPress={() => navigation.popToTop()}>Done</Button>
      </>
    );
  } else if (!a.ready) {
    action = state.user?.is_superuser ? (
      <Problem testID="connect-account-not-ready" say={`Signing in with ${name} isn’t set up yet. It needs your own app’s details first.`}
        action="Set it up in Accounts" onPress={() => navigation.navigate('Accounts')} />
    ) : (
      <Problem testID="connect-account-not-ready" say={`Signing in with ${name} isn’t set up yet. Ask whoever set up Jarvis to finish setting it up.`} />
    );
  } else {
    action = (
      <>
        <Text variant="bodySmall" style={muted}>
          {a.needs_more ? 'An add-on needs a little more access, so sign in once more. ' : ''}
          {name} will ask you to approve. Jarvis never sees your {name} password.
        </Text>
        <Button mode="contained" icon="login" testID="connect-account-sign-in" loading={signingIn !== null} disabled={signingIn !== null}
          onPress={() => void signIn(a)}>
          Continue with {name}
        </Button>
      </>
    );
  }

  return (
    <SetupScreen title={`Connect ${name}`} intro="What Jarvis can help with once you sign in." testID="connect-account">
      <Card mode="outlined">
        {USES[provider].map((u) => <List.Item key={u.name} title={u.name} description={u.sub} descriptionNumberOfLines={3} />)}
      </Card>
      <Text variant="bodySmall" style={muted}>These come from the {google ? 'Calendar add-on' : 'Email and Calendar add-ons'}.</Text>
      <Button mode="text" compact style={styles.start} onPress={() => findAddons(navigation)}>See add-ons</Button>
      {google && (
        <>
          <Text variant="bodySmall" style={muted}>Gmail connects separately through the Email add-on.</Text>
          <Button mode="text" compact style={styles.start} testID="connect-account-email-addon" onPress={() => findAddons(navigation)}>Get the Email add-on</Button>
        </>
      )}
      {action}
      {!!error && <HelperText type="error" visible testID="connect-account-sign-in-error">{error}</HelperText>}
      <Portal>{linkDialog}</Portal>
    </SetupScreen>
  );
};

const EMAIL_KEY = 'IMAP_HOST';
const CALENDAR_KEY = 'CALENDAR_TYPE';

/**
 * Saving an inbox: the values go, sealed, to every node this phone can read that has the Email
 * (or Calendar) add-on, each add-on getting only the keys it declares. A personal key (scope
 * "user") is filed under this person (buildSyncPushes), so each person connects their own inbox.
 */
function useInboxSave() {
  const qc = useQueryClient();
  const userId = useAuth().state.user?.id;
  const { reads, credentials, nodesLoading } = useCredentials();
  const find = (key: string) => credentials.find((c) => c.fields.some((f) => f.key === key));
  const email = find(EMAIL_KEY);
  const calendar = find(CALENDAR_KEY);
  const checking = nodesLoading || reads.some((r) => r.state === 'checking');
  const noKey = reads.filter((r) => r.state === 'no_key').map((r) => r.name);

  const save = async (values: Record<string, string>) => {
    for (const c of [email, calendar]) {
      if (!c) continue;
      const keys = c.fields.filter((f) => f.key in values).map((f) => ({ key: f.key, scope: f.scope }));
      const pushes = buildSyncPushes(keys, values, userId);
      for (const n of c.nodes) {
        for (const p of pushes) await encryptAndPushConfig(n.nodeId, 'settings:secrets', p);
        void qc.invalidateQueries({ queryKey: snapshotQueryKey(n.nodeId) });
      }
    }
  };
  return { email, calendar, checking, noKey, save };
}

/** What stands between this phone and saving: the add-on a screen needs, or the nodes' keys. */
const AddonsNeeded = ({ inbox, wants, navigation }: {
  inbox: ReturnType<typeof useInboxSave>;
  wants: ('email' | 'calendar')[];
  navigation: Nav;
}) => {
  const missing = wants.filter((w) => !inbox[w]);
  if (inbox.checking && missing.length) {
    return (
      <View style={styles.row} testID="connect-checking">
        <ActivityIndicator size={16} />
        <Text variant="bodySmall">Checking which add-ons your home has…</Text>
      </View>
    );
  }
  if (!missing.length) return null;
  if (inbox.noKey.length) {
    return (
      <Problem testID="connect-no-key" say={`This phone can’t reach the add-ons on ${joinNames(inbox.noKey)} yet: it needs their key.`}
        action="Fix it" onPress={() => navigation.navigate('Main', { screen: 'HouseholdTab', params: { screen: 'Credentials' } })} />
    );
  }
  const what = missing.map((m) => (m === 'email' ? 'Email' : 'Calendar'));
  return (
    <Problem testID="connect-needs-addon" action="Get it in Add-ons" onPress={() => findAddons(navigation)}
      say={`Jarvis needs the ${joinNames(what)} add-on${what.length > 1 ? 's' : ''} for this.`} />
  );
};

const APPLE_STEPS = [
  'Open Apple’s page below and sign in.',
  'Choose “App-Specific Passwords”, then “+”, and name it Jarvis.',
  'Copy the password Apple shows, then paste it below.',
];

// iCloud's servers (Apple's own published settings, the same as the N9 lookup gives for icloud.com).
const ICLOUD = { imap: 'imap.mail.me.com', imapPort: '993', smtp: 'smtp.mail.me.com', smtpPort: '587' };

const Saved = ({ what, navigation }: { what: string; navigation: Nav }) => (
  <>
    <Card mode="outlined" testID="connect-saved">
      <Card.Title title={`Your ${what} is connected`} titleVariant="titleMedium" />
      <Card.Content><Text variant="bodyMedium">Ask Jarvis “what’s in my inbox?” to try it.</Text></Card.Content>
    </Card>
    <Button mode="contained" testID="connect-done" onPress={() => navigation.popToTop()}>Done</Button>
  </>
);

/** ConnectApple: Apple's app-specific password, with the steps, typed here. */
export const ConnectAppleScreen = ({ navigation }: Props<'ConnectApple'>) => {
  const inbox = useInboxSave();
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const user = address.trim();

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await inbox.save({
        EMAIL_PROVIDER: 'imap', IMAP_HOST: ICLOUD.imap, IMAP_PORT: ICLOUD.imapPort, IMAP_USE_SSL: 'true',
        IMAP_USERNAME: user, IMAP_PASSWORD: password, SMTP_HOST: ICLOUD.smtp, SMTP_PORT: ICLOUD.smtpPort,
        SMTP_USERNAME: user, SMTP_PASSWORD: password,
        CALENDAR_TYPE: 'icloud', CALENDAR_USERNAME: user, CALENDAR_PASSWORD: password,
      });
      setSaved(true);
    } catch (err) {
      setError(settingErrorMessage(err, 'Couldn’t save it. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetupScreen title="Connect iCloud" intro="Apple asks for a special password just for Jarvis. It takes about a minute." testID="connect-apple">
      <Card mode="outlined">
        <Card.Content style={styles.gap}>
          {APPLE_STEPS.map((s, i) => (
            <View key={s} style={styles.row}>
              <Avatar.Text size={28} label={String(i + 1)} />
              <Text variant="bodyMedium" style={styles.flex}>{s}</Text>
            </View>
          ))}
        </Card.Content>
      </Card>
      <Button mode="outlined" icon="open-in-new" testID="connect-apple-open" onPress={() => void Linking.openURL('https://account.apple.com/account/manage').catch(() => {})}>
        Open Apple’s page
      </Button>
      {saved ? <Saved what="inbox and calendar" navigation={navigation} /> : (
        <>
          <TextInput mode="outlined" label="Your iCloud email" value={address} onChangeText={setAddress} testID="connect-apple-email"
            keyboardType="email-address" autoCapitalize="none" autoComplete="email" disabled={busy} />
          <TextInput mode="outlined" label="The password Apple showed" value={password} onChangeText={setPassword} testID="connect-apple-password"
            secureTextEntry autoCapitalize="none" disabled={busy} />
          <AddonsNeeded inbox={inbox} wants={inbox.email || inbox.calendar ? [] : ['email', 'calendar']} navigation={navigation} />
          {!!error && <Problem testID="connect-save-error" say={error} />}
          <Button mode="contained" testID="connect-apple-save" loading={busy}
            disabled={busy || !user.includes('@') || !password || (!inbox.email && !inbox.calendar)} onPress={() => void save()}>
            Connect
          </Button>
        </>
      )}
    </SetupScreen>
  );
};

/** ConnectOther: an address finds its mail servers (N9); the password goes in here. */
export const ConnectOtherScreen = ({ navigation }: Props<'ConnectOther'>) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const hh = useAuth().state.activeHouseholdId ?? '';
  const inbox = useInboxSave();
  const [address, setAddress] = useState('');
  const [asked, setAsked] = useState('');
  const found = useQuery({
    queryKey: ['mail-settings', hh, asked],
    queryFn: () => lookupMailSettings(hh, asked),
    enabled: asked !== '' && !!hh,
    retry: false,
    staleTime: Infinity,
  });
  const s = found.data;
  const [servers, setServers] = useState({ imapHost: '', imapPort: '993', imapSsl: true, smtpHost: '', smtpPort: '587' });
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  // A lookup fills the servers; they stay editable under Advanced.
  useEffect(() => {
    if (s?.found) {
      setServers({ imapHost: s.imap_host, imapPort: String(s.imap_port), imapSsl: s.imap_security === 'ssl', smtpHost: s.smtp_host, smtpPort: String(s.smtp_port) });
    }
  }, [s]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await inbox.save({
        EMAIL_PROVIDER: 'imap', IMAP_HOST: servers.imapHost.trim(), IMAP_PORT: servers.imapPort.trim(), IMAP_USE_SSL: String(servers.imapSsl),
        IMAP_USERNAME: asked, IMAP_PASSWORD: password, SMTP_HOST: servers.smtpHost.trim(), SMTP_PORT: servers.smtpPort.trim(),
        SMTP_USERNAME: asked, SMTP_PASSWORD: password,
      });
      setSaved(true);
    } catch (err) {
      setError(settingErrorMessage(err, 'Couldn’t save it. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const name = s ? s.provider_name || s.domain : '';
  const field = (label: string, key: 'imapHost' | 'imapPort' | 'smtpHost' | 'smtpPort', numeric = false) => (
    <TextInput mode="outlined" dense label={label} value={servers[key]} testID={`connect-other-${key}`} autoCapitalize="none" disabled={busy}
      keyboardType={numeric ? 'number-pad' : 'default'} onChangeText={(v) => setServers((x) => ({ ...x, [key]: v }))} />
  );

  return (
    <SetupScreen title="Connect your inbox" intro="Type your email address and Jarvis finds the right settings." testID="connect-other">
      <TextInput mode="outlined" label="Email" value={address} onChangeText={setAddress} testID="connect-other-email" keyboardType="email-address"
        autoCapitalize="none" autoComplete="email" onSubmitEditing={() => setAsked(address.trim())} />
      <Button mode="contained-tonal" testID="connect-other-find" loading={found.isFetching} disabled={!address.trim().includes('@') || found.isFetching}
        onPress={() => setAsked(address.trim())}>
        Find settings
      </Button>
      <Text variant="bodySmall" style={muted}>
        If Jarvis doesn’t already know the settings, it sends only the part after the @ to Mozilla’s public list and your email provider.
      </Text>
      {found.isError && <Problem testID="connect-other-error" say={settingErrorMessage(found.error, 'Couldn’t look that address up. Try again.')} onPress={() => void found.refetch()} />}
      {s?.provider ? (
        <Card mode="outlined" testID="connect-other-provider">
          <Card.Title title={`That’s a ${name} address`} titleVariant="titleMedium" />
          <Card.Content style={styles.gap}>
            {s.provider === 'google' ? (
              <>
                <Text variant="bodyMedium">Gmail connects through the Email add-on. Signing in with Google connects only your calendar.</Text>
                <Button mode="contained-tonal" testID="connect-other-email-addon" onPress={() => findAddons(navigation)}>Get the Email add-on</Button>
                <Button mode="outlined" testID="connect-other-use-provider" onPress={() => go(navigation, 'google')}>Connect Google Calendar</Button>
              </>
            ) : (
              <>
                <Text variant="bodyMedium">It connects with one sign-in.</Text>
                <Button mode="outlined" testID="connect-other-use-provider" onPress={() => go(navigation, s.provider as Provider)}>Use {name} instead</Button>
              </>
            )}
          </Card.Content>
        </Card>
      ) : s && saved ? <Saved what="inbox" navigation={navigation} /> : s ? (
        <>
          <Card mode="outlined" testID={s.found ? 'connect-other-found' : 'connect-other-not-found'}>
            <Card.Title title={s.found ? `Found ${name}’s settings` : `Jarvis couldn’t find the settings for ${s.domain}`} titleVariant="titleMedium" titleNumberOfLines={2} />
            <Card.Content style={styles.gap}>
              <Text variant="bodyMedium">{explain(s, name)}</Text>
              {s.found && s.needs_app_password && !!s.help_url && (
                <Button mode="text" compact style={styles.start} icon="open-in-new" testID="connect-other-help"
                  onPress={() => void Linking.openURL(s.help_url).catch(() => {})}>
                  Show me how
                </Button>
              )}
            </Card.Content>
          </Card>
          <TextInput mode="outlined" label={s.needs_app_password ? 'App password' : 'Password'} value={password} onChangeText={setPassword}
            testID="connect-other-password" secureTextEntry autoCapitalize="none" disabled={busy} />
          <Advanced summary="the mail servers" open={!s.found} testID="connect-other-advanced">
            {field('Incoming server (IMAP)', 'imapHost')}
            {field('Incoming port', 'imapPort', true)}
            <View style={styles.row}>
              <Text variant="bodyMedium" style={styles.flex}>Secure connection (SSL)</Text>
              <Switch value={servers.imapSsl} onValueChange={(v) => setServers((x) => ({ ...x, imapSsl: v }))} testID="connect-other-imapSsl" />
            </View>
            {field('Outgoing server (SMTP)', 'smtpHost')}
            {field('Outgoing port', 'smtpPort', true)}
            {s.found && <Text variant="bodySmall" style={muted}>Filled in for you.</Text>}
          </Advanced>
          <AddonsNeeded inbox={inbox} wants={['email']} navigation={navigation} />
          {!!error && <Problem testID="connect-save-error" say={error} />}
          <Button mode="contained" testID="connect-other-save" loading={busy} onPress={() => void save()}
            disabled={busy || !password || !servers.imapHost.trim() || !servers.smtpHost.trim() || !inbox.email}>
            Connect
          </Button>
        </>
      ) : null}
    </SetupScreen>
  );
};

const explain = (s: MailSettings, name: string): string => {
  if (!s.found) return 'Type them under Advanced. Your email provider’s help pages list them.';
  if (s.needs_app_password) return s.help_url ? `${name} needs an app password.` : `${name} needs an app password. Make one in your account’s security settings.`;
  return 'Use your email password. If it is refused, make an app password in your account’s security settings.';
};

const styles = StyleSheet.create({
  gap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  start: { alignSelf: 'flex-start' },
});
