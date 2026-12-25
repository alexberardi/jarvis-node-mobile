import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Avatar, Button, Card, Dialog, HelperText, Portal, Text, useTheme } from 'react-native-paper';

import {
  cancelAccount,
  confirmAccount,
  getPendingAccount,
  listAccounts,
  setAccountHome,
  signOutAccount,
  startAccountSignIn,
  type Account,
  type PendingAccount,
} from '../../api/accountsApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import StatusTag from '../../components/StatusTag';

const PROVIDER_ICON: Record<string, string> = { google: 'google', microsoft: 'microsoft', spotify: 'spotify' };

/** The confirm id jarvisd's callback puts on jarvis://auth-complete; null when the sign-in failed. */
const confirmId = (url: string): string | null => {
  const m = /[?&]confirm=([^&#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};

/** A finished sign-in waiting for this member to link it, with the household it was started in. */
type Pending = PendingAccount & { hh: string; confirm: string };

const status = (a: Account): string => {
  if (a.signed_in) {
    const who = a.email ? `Signed in as ${a.email}` : 'Signed in';
    return a.home ? `${who} · the home's account` : who;
  }
  if (!a.ready) return "Not set up on this server yet";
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
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const isAdmin = state.households.find((h) => h.id === hh)?.role === 'admin';
  const key = ['accounts', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listAccounts(hh), enabled: !!hh });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState<Account | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [linking, setLinking] = useState(false);
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const signIn = async (a: Account) => {
    setBusy(a.provider);
    setError('');
    let res: WebBrowser.WebBrowserAuthSessionResult;
    try {
      const url = await startAccountSignIn(hh, a.provider);
      res = await WebBrowser.openAuthSessionAsync(url, 'jarvis://auth-complete');
    } catch (err) {
      setError(settingErrorMessage(err, `Couldn't start the ${a.label} sign-in.`));
      setBusy(null);
      await reload();
      return;
    }
    // cancel/dismiss: the member closed the browser, nothing to say.
    if (res.type === 'success') {
      const confirm = confirmId(res.url);
      if (!confirm) {
        setError(`The ${a.label} sign-in didn't finish. Try again.`);
      } else {
        try {
          setPending({ ...(await getPendingAccount(hh, confirm)), hh, confirm });
        } catch (err) {
          setError(settingErrorMessage(err, `Couldn't finish the ${a.label} sign-in.`));
        }
      }
    }
    setBusy(null);
    await reload();
  };

  const link = async (yes: boolean) => {
    const p = pending;
    if (!p || linking) return;
    setLinking(true);
    setError('');
    try {
      await (yes ? confirmAccount(p.hh, p.confirm) : cancelAccount(p.hh, p.confirm));
    } catch (err) {
      setError(settingErrorMessage(err, yes ? "Couldn't link the sign-in." : "Couldn't cancel the sign-in."));
    } finally {
      setLinking(false);
      setPending(null);
      await reload();
    }
  };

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

  const items = q.data ?? [];
  const spotify = items.find((a) => a.provider === 'spotify');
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
              subtitle={status(a)}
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
              {(!a.signed_in || a.needs_more) && (
                <Button mode="contained" icon="login" onPress={() => void signIn(a)} loading={busy === a.provider}
                  disabled={busy !== null || !a.ready} testID={`account-${a.provider}-sign-in`}>
                  {a.signed_in ? 'Sign in again' : 'Sign in'}
                </Button>
              )}
            </Card.Actions>
          </Card>
        ))}
        {spotify?.ready && !spotify.signed_in && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="accounts-spotify-limit">
            Spotify lets in only the people your home has added to its Spotify app, up to 25. If Spotify turns you away,
            ask an admin to add you.
          </Text>
        )}
        <ScreenAdvanced id="accounts">
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            A household can use its own sign-in app for any of these instead of Jarvis Automation's. An admin enters
            its client ID (and secret, if it has one) on Jarvis on your computer, and registers this redirect address
            with it:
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
        <Dialog visible={!!pending} onDismiss={() => void link(false)} dismissable={!linking} testID="account-link-dialog">
          <Dialog.Title>
            Link {pending?.email || `this ${pending?.label} account`} to {pending?.user} in {pending?.household}?
          </Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Only link it if you just signed in yourself. Add-ons then use this sign-in for you.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => void link(false)} disabled={linking} testID="account-link-cancel">Cancel</Button>
            <Button mode="contained" onPress={() => void link(true)} loading={linking} disabled={linking} testID="account-link-confirm">
              Link
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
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
});

export default AccountsScreen;
