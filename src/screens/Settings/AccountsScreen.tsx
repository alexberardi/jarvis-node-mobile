import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Avatar, Button, Card, Dialog, HelperText, List, Portal, Text, TextInput, useTheme } from 'react-native-paper';

import { listAccounts, setAccountApp, setAccountHome, signOutAccount, type Account } from '../../api/accountsApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { browsePackages } from '../../api/pantryApi';
import { useAuth } from '../../auth/AuthContext';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import StatusTag from '../../components/StatusTag';
import { useAccountSignIn } from '../../hooks/useAccountSignIn';
import type { RootStackParamList } from '../../navigation/types';
import { loadPantryStores, usePantryStores } from '../../services/pantryStores';

const PROVIDER_ICON: Record<string, string> = { google: 'google', microsoft: 'microsoft', spotify: 'spotify' };

const status = (a: Account, isAdmin: boolean): string => {
  if (a.signed_in) {
    const who = a.email ? `Signed in as ${a.email}` : 'Signed in';
    return a.home ? `${who} · the home's account` : who;
  }
  if (!a.ready) {
    // Google and Microsoft come with Jarvis's own app when the server has one; nobody sets them up here.
    if (a.provider !== 'spotify') return `${a.label} sign-in is coming soon`;
    return isAdmin ? 'Not set up yet' : `Ask an admin to set up ${a.label} sign-in`;
  }
  return a.home_set ? "Not signed in · speakers use the home's account for you" : 'Not signed in';
};

/**
 * AccountsScreen is Accounts (jarvis-server docs/SIMPLE-SETUP.md S6, N1): the caller's own
 * sign-ins (Google, Microsoft, Spotify) in this household, shared by every add-on that needs one.
 * Signing in opens the provider in the browser; jarvisd's callback stores nothing and ends on
 * jarvis://auth-complete?confirm=<id>, which closes it. The member then links the sign-in here
 * (asking is the login-CSRF protection, so it is never confirmed unasked). jarvisd keeps the
 * tokens, never the phone.
 */
const AccountsScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const theme = useTheme();
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const isAdmin = state.households.find((h) => h.id === hh)?.role === 'admin';
  const key = ['accounts', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listAccounts(hh), enabled: !!hh });
  const [ownBusy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState<Account | null>(null);
  const [settingUp, setSettingUp] = useState<Account | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: key });
  const { signIn, signingIn, linkDialog, offer, setOffer } = useAccountSignIn(hh, setError, reload);

  const signOut = async () => {
    const a = signingOut;
    if (!a) return;
    setSigningOut(null);
    setBusy(a.provider);
    setError('');
    try {
      await signOutAccount(hh, a.provider);
    } catch (err) {
      setError(settingErrorMessage(err, `Couldn't sign out of ${a.label}.`));
    } finally {
      setBusy(null);
      await reload();
    }
  };

  const setHome = async (a: Account) => {
    setBusy(a.provider);
    setError('');
    try {
      await setAccountHome(hh, a.provider, !a.home);
    } catch (err) {
      setError(settingErrorMessage(err, "Couldn't change the home account."));
    } finally {
      setBusy(null);
      await reload();
    }
  };

  const busy = ownBusy ?? signingIn;
  const items = q.data ?? [];
  const spotify = items.find((a) => a.provider === 'spotify');
  const offered = offer ? items.find((a) => a.provider === offer) : undefined;
  const role = state.households.find((h) => h.id === hh)?.role;
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Accounts" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        testID="accounts-screen"
      >
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Sign in once to each account, and every add-on that needs it uses that sign-in. Each person signs in for
          themselves.
        </Text>
        {!!error && <HelperText type="error" visible testID="accounts-error">{error}</HelperText>}
        {q.isLoading && <ActivityIndicator style={styles.loading} />}
        {q.isError && (
          <View style={styles.empty}>
            <Text variant="bodyMedium">{settingErrorMessage(q.error, "Couldn't load your accounts.")}</Text>
            <Button onPress={() => q.refetch()}>Try again</Button>
          </View>
        )}
        {items.map((a) => (
          <Card key={a.provider} mode="outlined" style={styles.card} testID={`account-${a.provider}`}>
            <Card.Title
              title={a.label}
              subtitle={status(a, isAdmin)}
              subtitleNumberOfLines={2}
              left={(props) => <Avatar.Icon {...props} icon={PROVIDER_ICON[a.provider] ?? 'account-key-outline'} />}
            />
            {a.signed_in && a.needs_more && (
              <Card.Content style={styles.tags}>
                <StatusTag label="An add-on needs more: sign in again" tone="need" />
              </Card.Content>
            )}
            <Card.Actions>
              {/* Signed in only: jarvisd answers 409 "Sign in with Spotify first" otherwise. */}
              {isAdmin && a.home_account && a.signed_in && (
                <Button onPress={() => void setHome(a)} disabled={busy !== null} testID={`account-${a.provider}-home`}>
                  {a.home ? 'Stop using for the home' : 'Use for the home'}
                </Button>
              )}
              {a.signed_in && (
                <Button onPress={() => setSigningOut(a)} disabled={busy !== null} testID={`account-${a.provider}-sign-out`}>
                  Sign out
                </Button>
              )}
              {isAdmin && !a.ready && !a.signed_in && a.provider === 'spotify' && (
                <Button mode="contained" icon="cog-outline" onPress={() => setSettingUp(a)} disabled={busy !== null}
                  testID={`account-${a.provider}-set-up`}>
                  Set up
                </Button>
              )}
              {(a.signed_in ? a.needs_more : a.ready) && (
                <Button mode="contained" icon="login" onPress={() => void signIn(a)} loading={busy === a.provider}
                  disabled={busy !== null || !a.ready} testID={`account-${a.provider}-sign-in`}>
                  {a.signed_in ? 'Sign in again' : a.provider === 'spotify' ? 'Sign in' : `Continue with ${a.label}`}
                </Button>
              )}
            </Card.Actions>
          </Card>
        ))}
        {offered && (
          <UseWithOffer account={offered} hh={hh} canInstall={role === 'admin' || role === 'power_user'} onClose={() => setOffer(null)}
            onInstall={(commandName) =>
              navigation.navigate('Main', { screen: 'StoreTab', params: { screen: 'StoreDetail', params: { commandName } } })} />
        )}
        {spotify?.ready && !spotify.signed_in && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="accounts-spotify-limit">
            Spotify lets in only the people your home has added to its Spotify app, up to 25. If Spotify turns you away,
            ask an admin to add you.
          </Text>
        )}
        <ScreenAdvanced id="accounts">
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            A household can use its own sign-in app for any of these instead of Jarvis Automation's, registered with
            this redirect address:
          </Text>
          {items.map((a) => (
            <View key={a.provider} style={styles.gap}>
              <Text variant="labelMedium">{a.label}</Text>
              {a.provider === 'spotify' ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="accounts-spotify-advanced">
                  Spotify needs your home's own app (developer.spotify.com): an admin enters its client ID, no secret, on
                  Jarvis on your computer. Register this redirect URL in it:{' '}
                  <Text selectable style={{ color: theme.colors.onSurface }} testID="account-spotify-callback">{a.callback_url}</Text>
                  . Until Spotify approves the app, add each person's Spotify email under its Users and Access, up to 25.
                </Text>
              ) : (
                <Text variant="bodySmall" selectable testID={`account-${a.provider}-callback`}>{a.callback_url}</Text>
              )}
              {isAdmin && a.provider !== 'spotify' && (
                <Button compact icon="cog-outline" style={{ alignSelf: 'flex-start' }} onPress={() => setSettingUp(a)}
                  disabled={busy !== null} testID={`account-${a.provider}-own-app`}>
                  {`Use your own ${a.label} app`}
                </Button>
              )}
              {a.signed_in && a.scopes.length > 0 && (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  Allowed: {a.scopes.join(', ')}
                </Text>
              )}
            </View>
          ))}
        </ScreenAdvanced>
      </ScrollView>
      <Portal>
        <Dialog visible={!!signingOut} onDismiss={() => setSigningOut(null)}>
          <Dialog.Title>Sign out of {signingOut?.label}?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Add-ons that use it stop reaching your {signingOut?.label} account until you sign in again.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setSigningOut(null)}>Stay signed in</Button>
            <Button textColor={theme.colors.error} onPress={() => void signOut()} testID="account-sign-out-confirm">Sign out</Button>
          </Dialog.Actions>
        </Dialog>
        {linkDialog}
        {settingUp && (
          <SetUpDialog account={settingUp} hh={hh} onClose={() => setSettingUp(null)}
            onSaved={() => { setSettingUp(null); void reload(); }} />
        )}
      </Portal>
    </View>
  );
};

/**
 * UseWithOffer lists the Pantry add-ons that use a sign-in just linked (jarvis-server #212's list), each
 * with Install (the store's own page installs it), or On when this member's add-ons already use it.
 * Installing is for admins and power users, as in the store; a member is told to ask an admin.
 * Nothing shows when there are none or the Pantry can't be read: the sign-in itself went through.
 */
const UseWithOffer = ({ account, hh, canInstall, onClose, onInstall }: {
  account: Account; hh: string; canInstall: boolean; onClose: () => void; onInstall: (commandName: string) => void;
}) => {
  const theme = useTheme();
  // The household's store list is read by the Pantry tab; on a fresh launch straight to Accounts
  // it isn't yet, and browsePackages would ask the fallback Pantry (item 219).
  const { store, loaded } = usePantryStores();
  useEffect(() => {
    if (!loaded && hh) void loadPantryStores(hh);
  }, [loaded, hh]);
  const list = useQuery({
    queryKey: ['store', 'provider', account.provider, store?.url],
    queryFn: () => browsePackages({ provider: account.provider }),
    enabled: loaded,
    retry: false,
  });
  // Pantry filters by ?provider=; checked again here in case a store ignores it.
  const pkgs = (list.data?.commands ?? []).filter((p) => p.sign_ins?.some((s) => s.provider === account.provider));
  if (pkgs.length === 0) return null;
  const on = new Set((account.package_scopes ?? []).map((s) => s.package));
  return (
    <Card mode="outlined" style={styles.card} testID="account-offer">
      <Card.Title title={`Use your ${account.label} account with:`} titleVariant="titleSmall" />
      {pkgs.map((p) => (
        <List.Item key={p.command_name} title={p.display_name} description={p.description} descriptionNumberOfLines={2}
          right={() => on.has(p.command_name) ? (
            <View style={styles.offerEnd} testID={`account-offer-${p.command_name}-on`}><StatusTag label="On" tone="ok" /></View>
          ) : canInstall ? (
            <Button mode="contained" compact style={styles.offerEnd} onPress={() => onInstall(p.command_name)}
              accessibilityLabel={`Install ${p.display_name}`} testID={`account-offer-${p.command_name}-install`}>
              Install
            </Button>
          ) : (
            <Text variant="bodySmall" style={[styles.offerEnd, { color: theme.colors.onSurfaceVariant }]}
              testID={`account-offer-${p.command_name}-ask`}>
              Ask an admin
            </Text>
          )} />
      ))}
      <Card.Actions>
        <Button onPress={onClose} testID="account-offer-not-now">Not now</Button>
      </Card.Actions>
    </Card>
  );
};

/** Where each provider's app is made, and what to do there (SIMPLE-SETUP: plain steps, as on the web). */
const SETUP: Record<string, { console: string; where: string; make: string }> = {
  google: {
    console: 'https://console.cloud.google.com/apis/credentials',
    where: 'Google Cloud credentials',
    make: 'Create an OAuth client ID of type "Web application".',
  },
  microsoft: {
    console: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    where: 'Microsoft Entra app registrations',
    make: 'Register a new app for personal and work accounts, then add a client secret under "Certificates & secrets".',
  },
  spotify: {
    console: 'https://developer.spotify.com/dashboard',
    where: 'the Spotify developer dashboard',
    make: 'Create an app that uses the Web API. Then add each person\'s Spotify email under "User Management", up to 25.',
  },
};

/** An admin sets up the household's own app for a sign-in (Spotify's row, or Advanced for Google and Microsoft), in three steps. */
const SetUpDialog = ({ account: a, hh, onClose, onSaved }: {
  account: Account; hh: string; onClose: () => void; onSaved: () => void;
}) => {
  const theme = useTheme();
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const how = SETUP[a.provider];
  // Servers before jarvis-server #190 don't send `public`; Spotify is the one without a secret.
  const isPublic = a.public ?? a.provider === 'spotify';
  const valid = id.trim() !== '' && (isPublic || secret.trim() !== '');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      // The secret first: the client ID is what makes the sign-in ready.
      if (!isPublic) await setAccountApp(hh, a.provider, 'client_secret', secret.trim());
      await setAccountApp(hh, a.provider, 'client_id', id.trim());
      onSaved();
    } catch (err) {
      setError(settingErrorMessage(err, `Couldn't set up ${a.label} sign-in.`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog visible onDismiss={() => !saving && onClose()} testID="account-setup">
      <Dialog.Title>Set up {a.label} sign-in</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.setup}>
          <Text variant="bodyMedium" style={styles.step}>
            Your home signs in with its own {a.label} app. It takes a few minutes, once.
          </Text>
          <Text variant="bodyMedium" style={styles.step}>
            1. Open{' '}
            <Text style={{ color: theme.colors.primary, textDecorationLine: 'underline' }} testID="account-setup-console"
              onPress={() => void Linking.openURL(how?.console ?? '')}>
              {how?.where ?? a.label}
            </Text>
            . {how?.make}
          </Text>
          <Text variant="bodyMedium">2. Add this redirect URL to it:</Text>
          <Text variant="bodySmall" selectable testID="account-setup-redirect">{a.callback_url}</Text>
          <Button compact icon={copied ? 'check' : 'content-copy'} style={{ alignSelf: 'flex-start' }} testID="account-setup-copy"
            onPress={() => void Clipboard.setStringAsync(a.callback_url).then(() => setCopied(true), () => {})}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Text variant="bodyMedium">
            3. {isPublic ? 'Paste its client ID here.' : 'Paste its client ID and client secret here.'}
          </Text>
          <TextInput mode="outlined" label="Client ID" value={id} onChangeText={setId} autoCapitalize="none"
            autoCorrect={false} style={styles.input} testID="account-setup-id" />
          {!isPublic && (
            <TextInput mode="outlined" label="Client secret" value={secret} onChangeText={setSecret} secureTextEntry
              autoCapitalize="none" autoCorrect={false} style={styles.input} testID="account-setup-secret" />
          )}
          {!!error && <HelperText type="error" visible testID="account-setup-error">{error}</HelperText>}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onClose} disabled={saving}>Cancel</Button>
        <Button onPress={() => void save()} loading={saving} disabled={!valid || saving} testID="account-setup-save">Save</Button>
      </Dialog.Actions>
    </Dialog>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  card: { marginBottom: 12, overflow: 'hidden' },
  tags: { flexDirection: 'row' },
  loading: { marginTop: 32 },
  empty: { alignItems: 'center', gap: 8, marginTop: 32 },
  gap: { gap: 2 },
  dialogArea: { paddingHorizontal: 24, maxHeight: 460 },
  setup: { paddingVertical: 12 },
  step: { marginBottom: 8 },
  input: { marginTop: 8 },
  offerEnd: { alignSelf: 'center' },
});

export default AccountsScreen;
