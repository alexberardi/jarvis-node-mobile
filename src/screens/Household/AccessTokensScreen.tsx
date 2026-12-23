import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Dialog,
  HelperText,
  Icon,
  IconButton,
  Portal,
  SegmentedButtons,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import { createMCPToken, listMCPTokens, mcpUrl, revokeMCPToken, type MCPToken, type NewMCPToken } from '../../api/mcpTokensApi';
import { useAuth } from '../../auth/AuthContext';

const detailOf = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? fallback;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

const lastUsed = (iso: string | null, now = Date.now()): string => {
  if (!iso) return 'Never used';
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Last used just now';
  if (s < 3600) return `Last used ${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `Last used ${Math.floor(s / 3600)} h ago`;
  return `Last used ${day(iso)}`;
};

/**
 * AccessTokensScreen lets another assistant (Claude Code, Cursor, Claude Desktop) use Jarvis as
 * an MCP server (jarvis-server SKILLS-AND-MCP-SERVER.md M3): a token acts as the member in this
 * household until it expires or is revoked. The web app's Access tokens page is its twin.
 */
const AccessTokensScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const key = ['mcp-tokens', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listMCPTokens(hh), enabled: !!hh });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<NewMCPToken | null>(null);
  const [revoking, setRevoking] = useState<MCPToken | null>(null);
  const [error, setError] = useState('');
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const [busy, setBusy] = useState(false);
  const revoke = async () => {
    if (!revoking || busy) return;
    setBusy(true);
    setError('');
    try {
      await revokeMCPToken(hh, revoking.id);
    } catch (err) {
      setError(detailOf(err, "Couldn't revoke it."));
    } finally {
      setRevoking(null);
      setBusy(false);
      await reload(); // also on failure: it may already be gone elsewhere
    }
  };

  const items = q.data ?? [];
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Access tokens" />
        <Appbar.Action icon="plus" accessibilityLabel="New token" testID="tokens-add" onPress={() => setCreating(true)} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Let another assistant, such as Claude Code, Cursor or Claude Desktop, use Jarvis. A token acts as you in this household, with your tools and connectors.
        </Text>
        <Card mode="outlined" style={styles.card}>
          <Card.Content>
            <CopyRow label="Jarvis's MCP address" value={mcpUrl()} testID="tokens-address" />
          </Card.Content>
        </Card>
        {!!error && <HelperText type="error" visible testID="tokens-error">{error}</HelperText>}
        {q.isLoading && <ActivityIndicator style={styles.loading} />}
        {q.isError && (
          <View style={styles.empty}>
            <Text variant="bodyMedium">{detailOf(q.error, "Couldn't load your tokens.")}</Text>
            <Button onPress={() => q.refetch()}>Try again</Button>
          </View>
        )}
        {q.isSuccess && items.length === 0 && (
          <View style={styles.empty} testID="tokens-empty">
            <Icon source="key-outline" size={32} color={theme.colors.onSurfaceVariant} />
            <Text variant="titleMedium">No tokens yet</Text>
            <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
              Make one for each app or computer, so you can revoke one without the others.
            </Text>
            <Button mode="contained" icon="plus" onPress={() => setCreating(true)}>New token</Button>
          </View>
        )}
        {items.map((t) => (
          <Card key={t.id} mode="outlined" style={styles.card} testID={`token-${t.id}`}>
            <Card.Content style={styles.row}>
              <View style={styles.flex}>
                <Text variant="titleMedium">{t.name}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {lastUsed(t.last_used_at)} · {t.expires_at ? `Expires ${day(t.expires_at)}` : 'Never expires'}
                </Text>
              </View>
              <IconButton icon="delete-outline" accessibilityLabel={`Revoke ${t.name}`} onPress={() => setRevoking(t)} testID={`token-${t.id}-revoke`} />
            </Card.Content>
          </Card>
        ))}
      </ScrollView>

      <Portal>
        {creating && (
          <CreateDialog
            hh={hh}
            onClose={() => setCreating(false)}
            onCreated={(t) => {
              setCreating(false);
              setCreated(t);
              void reload();
            }}
          />
        )}
        {created && <CreatedDialog token={created} onClose={() => setCreated(null)} />}
        <Dialog visible={!!revoking} onDismiss={() => setRevoking(null)}>
          <Dialog.Title>Revoke {revoking?.name}?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Anything using it stops working right away.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRevoking(null)}>Keep it</Button>
            <Button textColor={theme.colors.error} onPress={() => void revoke()} loading={busy} disabled={busy} testID="tokens-revoke-confirm">Revoke</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
};

const CopyRow = ({ label, value, testID }: { label: string; value: string; testID?: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.copy}>
      <Text variant="labelMedium">{label}</Text>
      <Text variant="bodyMedium" selectable style={styles.mono} testID={testID}>{value}</Text>
      <View style={styles.row}>
        <Button compact icon={copied ? 'check' : 'content-copy'} accessibilityLabel={`Copy ${label}`}
          onPress={() => void Clipboard.setStringAsync(value).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </View>
    </View>
  );
};

// The dialogs render in Paper's Portal, outside the QueryClientProvider: no query hooks here.
const CreateDialog = ({ hh, onClose, onCreated }: { hh: string; onClose: () => void; onCreated: (t: NewMCPToken) => void }) => {
  const [name, setName] = useState('');
  const [days, setDays] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ready = name.trim() !== '';

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      onCreated(await createMCPToken(hh, name.trim(), Number(days) as 0 | 30 | 90));
    } catch (err) {
      setError(detailOf(err, "Couldn't make the token."));
      setSaving(false);
    }
  };

  return (
    <Dialog visible onDismiss={() => !saving && onClose()}>
      <Dialog.Title>New access token</Dialog.Title>
      <Dialog.Content>
        <Text variant="bodySmall" style={styles.dialogIntro}>Name it after where you'll use it, so you know which one to revoke.</Text>
        <TextInput label="Name" mode="outlined" value={name} onChangeText={setName} maxLength={60}
          placeholder="e.g. Claude Code on my laptop" testID="token-name" />
        <Text variant="labelMedium" style={styles.field}>Expires</Text>
        <SegmentedButtons
          value={days}
          onValueChange={setDays}
          style={styles.segments}
          buttons={[
            { value: '0', label: 'Never', testID: 'token-expiry-never' },
            { value: '30', label: '30 days', testID: 'token-expiry-30' },
            { value: '90', label: '90 days', testID: 'token-expiry-90' },
          ]}
        />
        {!!error && <HelperText type="error" visible testID="token-create-error">{error}</HelperText>}
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose} disabled={saving}>Cancel</Button>
        <Button mode="contained" onPress={() => void save()} loading={saving} disabled={!ready || saving} testID="token-create-save">Make token</Button>
      </Dialog.Actions>
    </Dialog>
  );
};

const CreatedDialog = ({ token: t, onClose }: { token: NewMCPToken; onClose: () => void }) => {
  const theme = useTheme();
  // Only Done closes it: a stray tap or Back would lose the one copy of the token.
  return (
    <Dialog visible onDismiss={onClose} dismissable={false} dismissableBackButton={false}>
      <Dialog.Title>{t.name} is ready</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <ScrollView>
          <Text variant="bodySmall" style={styles.dialogIntro}>Copy the token now: Jarvis won't show it again.</Text>
          <CopyRow label="Token" value={t.token} testID="token-value" />
          <Text variant="bodySmall" style={[styles.dialogIntro, { color: theme.colors.onSurfaceVariant }]}>
            Add Jarvis's MCP address to the assistant as a streamable HTTP server, with the token as an Authorization: Bearer header.
          </Text>
          <Text variant="bodySmall" style={[styles.dialogIntro, { color: theme.colors.error }]}>
            Anyone with this token can use Jarvis as you, without asking first. Keep it private.
          </Text>
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button mode="contained" onPress={onClose} testID="token-created-done">Done</Button>
      </Dialog.Actions>
    </Dialog>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  card: { marginBottom: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1, gap: 2 },
  copy: { gap: 4 },
  mono: { fontFamily: 'monospace' },
  loading: { marginTop: 32 },
  empty: { alignItems: 'center', gap: 8, marginTop: 32, paddingHorizontal: 16 },
  center: { textAlign: 'center' },
  dialogArea: { paddingHorizontal: 24, maxHeight: 460 },
  dialogIntro: { marginVertical: 8 },
  field: { marginTop: 12 },
  segments: { marginTop: 6 },
});

export default AccessTokensScreen;
