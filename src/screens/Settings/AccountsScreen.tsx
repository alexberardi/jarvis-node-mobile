import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Avatar, Button, Card, Dialog, HelperText, Portal, Text, useTheme } from 'react-native-paper';

import { listAccounts, signOutAccount, startAccountSignIn, type Account } from '../../api/accountsApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import StatusTag from '../../components/StatusTag';

const PROVIDER_ICON: Record<string, string> = { google: 'google', microsoft: 'microsoft' };

const status = (a: Account): string => {
  if (a.signed_in) return a.email ? `Signed in as ${a.email}` : 'Signed in';
  if (!a.ready) return "Not set up on this server yet";
  return 'Not signed in';
};

/**
 * AccountsScreen is Accounts (jarvis-server docs/SIMPLE-SETUP.md S6, N1): the caller's own
 * Google and Microsoft sign-ins in this household, shared by every add-on that needs one.
 * Signing in opens the provider in the browser; jarvisd's callback ends on
 * jarvis://auth-complete, which closes it. jarvisd keeps the tokens, never the phone.
 */
const AccountsScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const key = ['accounts', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listAccounts(hh), enabled: !!hh });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState<Account | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const signIn = async (a: Account) => {
    setBusy(a.provider);
    setError('');
    try {
      const url = await startAccountSignIn(hh, a.provider);
      await WebBrowser.openAuthSessionAsync(url, 'jarvis://auth-complete');
    } catch (err) {
      setError(settingErrorMessage(err, `Couldn't start the ${a.label} sign-in.`));
    } finally {
      setBusy(null);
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

  const items = q.data ?? [];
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
          Sign in once with Google or Microsoft, and every add-on that needs it uses that sign-in. Each person signs in
          for themselves.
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
        <ScreenAdvanced id="accounts">
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            A household can use its own Google or Microsoft sign-in app instead of Jarvis Automation's. An admin enters
            its client ID and secret on Jarvis on your computer, and registers this redirect address with it:
          </Text>
          {items.map((a) => (
            <View key={a.provider} style={styles.gap}>
              <Text variant="labelMedium">{a.label}</Text>
              <Text variant="bodySmall" selectable testID={`account-${a.provider}-callback`}>{a.callback_url}</Text>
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
