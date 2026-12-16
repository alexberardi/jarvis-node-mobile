import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Dialog,
  Divider,
  HelperText,
  Icon,
  IconButton,
  Portal,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import {
  addConnector,
  connectorSignIn,
  listConnectors,
  refreshConnector,
  removeConnector,
  switchConnectorTool,
  type Connector,
} from '../../api/connectorsApi';
import { useAuth } from '../../auth/AuthContext';
import StatusTag from '../../components/StatusTag';

const needsSignIn = (c: Connector) => c.auth === 'oauth' && !c.signed_in;
const detailOf = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? fallback;

/**
 * ConnectorsScreen is the member's own MCP servers (jarvis-server ALWAYS-ON.md G7): add one by
 * its address, sign in when it asks, switch its tools. jarvisd holds the key or sign-in.
 */
const ConnectorsScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const key = ['connectors', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listConnectors(hh), enabled: !!hh });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Connector | null>(null);
  const [error, setError] = useState('');
  // A connector whose server needs a client id entered by hand, and where its sign-in comes back.
  const [needsClient, setNeedsClient] = useState<{ connector: Connector; callback: string } | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const signIn = async (c: Connector, client?: { client_id: string; client_secret?: string }) => {
    setError('');
    let url: string;
    try {
      url = await connectorSignIn(hh, c.id, client);
    } catch (err) {
      const body = (err as { response?: { data?: { code?: string; callback_url?: string } } })?.response?.data;
      if (body?.code === 'connector_no_registration' && body.callback_url) {
        setNeedsClient({ connector: c, callback: body.callback_url });
      } else {
        setError(detailOf(err, "Couldn't start the sign-in."));
      }
      return;
    }
    setNeedsClient(null);
    try {
      // jarvisd's callback ends on jarvis://auth-complete, which closes the browser.
      await WebBrowser.openAuthSessionAsync(url, 'jarvis://auth-complete');
    } catch (err) {
      setError(detailOf(err, "Couldn't start the sign-in."));
    }
    await reload();
  };

  const remove = async () => {
    if (!removing) return;
    try {
      await removeConnector(hh, removing.id);
      setRemoving(null);
      await reload();
    } catch (err) {
      setRemoving(null);
      setError(detailOf(err, "Couldn't remove it."));
    }
  };

  const items = q.data?.connectors ?? [];
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Connectors" />
        <Appbar.Action icon="plus" accessibilityLabel="Add connector" testID="connectors-add" onPress={() => setAdding(true)} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Other apps' tools that Jarvis can use for you, from MCP servers you add. Only you can use the ones you add.
        </Text>
        {!!q.data?.model_warning && (
          <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.tertiaryContainer }]} testID="connectors-warning">
            <Card.Content style={styles.row}>
              <Icon source="alert-outline" size={20} color={theme.colors.onTertiaryContainer} />
              <View style={styles.flex}>
                <Text variant="titleSmall" style={{ color: theme.colors.onTertiaryContainer }}>Many tools for a small model</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onTertiaryContainer }}>{q.data.model_warning}</Text>
              </View>
            </Card.Content>
          </Card>
        )}
        {!!error && <HelperText type="error" visible testID="connectors-error">{error}</HelperText>}
        {q.isLoading && <ActivityIndicator style={styles.loading} />}
        {q.isError && (
          <View style={styles.empty}>
            <Text variant="bodyMedium">{detailOf(q.error, "Couldn't load your connectors.")}</Text>
            <Button onPress={() => q.refetch()}>Try again</Button>
          </View>
        )}
        {q.isSuccess && items.length === 0 && (
          <View style={styles.empty} testID="connectors-empty">
            <Icon source="power-plug-outline" size={32} color={theme.colors.onSurfaceVariant} />
            <Text variant="titleMedium">No connectors yet</Text>
            <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
              Add an MCP server by its address, such as one for your notes, tasks or calendar. Jarvis can then use its tools in chat, voice and errands.
            </Text>
            <Button mode="contained" icon="plus" onPress={() => setAdding(true)}>Add connector</Button>
          </View>
        )}
        {items.map((c) => (
          <ConnectorCard key={c.id} hh={hh} connector={c} onSignIn={() => void signIn(c)} onRemove={() => setRemoving(c)} onError={setError} />
        ))}
      </ScrollView>

      <Portal>
        {adding && <AddDialog hh={hh} onAdded={reload} onClose={() => setAdding(false)} />}
        {needsClient && (
          <ClientDialog
            name={needsClient.connector.name}
            callback={needsClient.callback}
            onClose={() => setNeedsClient(null)}
            onSignIn={(client) => void signIn(needsClient.connector, client)}
          />
        )}
        <Dialog visible={!!removing} onDismiss={() => setRemoving(null)}>
          <Dialog.Title>Remove {removing?.name}?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Jarvis stops using its tools and forgets its key or sign-in.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRemoving(null)}>Keep it</Button>
            <Button textColor={theme.colors.error} onPress={() => void remove()} testID="connectors-remove-confirm">Remove</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
};

const ConnectorCard = ({ hh, connector: c, onSignIn, onRemove, onError }: {
  hh: string; connector: Connector; onSignIn: () => void; onRemove: () => void; onError: (e: string) => void;
}) => {
  const theme = useTheme();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const on = c.tools.filter((t) => t.on).length;

  const run = async (what: string, fn: () => Promise<unknown>, fallback: string) => {
    setBusy(what);
    onError('');
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['connectors', hh] });
    } catch (err) {
      onError(detailOf(err, fallback));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card mode="outlined" style={styles.card} testID={`connector-${c.id}`}>
      <Card.Content style={styles.row}>
        <View style={styles.flex}>
          <Text variant="titleMedium">{c.name}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} selectable>{c.url}</Text>
          <View style={styles.tags}>
            <StatusTag
              label={needsSignIn(c) ? 'Needs sign-in' : c.auth === 'oauth' ? 'Signed in' : c.auth === 'key' ? 'API key' : 'No sign-in'}
              tone={needsSignIn(c) ? 'need' : c.auth === 'oauth' ? 'ok' : 'off'}
            />
            {!needsSignIn(c) && <StatusTag label={c.tools.length ? `${on} of ${c.tools.length} tools on` : 'No tools'} tone="off" />}
          </View>
        </View>
        {!needsSignIn(c) && (
          <IconButton icon="refresh" accessibilityLabel={`Refresh ${c.name}'s tools`} disabled={busy === 'refresh'}
            onPress={() => void run('refresh', () => refreshConnector(hh, c.id), "Couldn't refresh it.")} />
        )}
        <IconButton icon="delete-outline" accessibilityLabel={`Remove ${c.name}`} onPress={onRemove} testID={`connector-${c.id}-remove`} />
      </Card.Content>
      {needsSignIn(c) && (
        <Card.Actions>
          <Button mode="contained" icon="login" onPress={onSignIn} testID={`connector-${c.id}-sign-in`}>Sign in</Button>
        </Card.Actions>
      )}
      {!!c.last_error && (
        <Card.Content>
          <HelperText type="error" visible>Couldn't reach it last time: {c.last_error}</HelperText>
          {c.auth === 'oauth' && c.signed_in && <Button icon="login" onPress={onSignIn}>Sign in again</Button>}
        </Card.Content>
      )}
      {c.tools.length > 0 && (
        <View>
          <Divider />
          <Button
            onPress={() => setOpen(!open)}
            icon={open ? 'chevron-up' : 'chevron-down'}
            contentStyle={styles.toggle}
            accessibilityState={{ expanded: open }}
            testID={`connector-${c.id}-tools`}
          >
            {open ? 'Hide tools' : 'Show tools'}
          </Button>
          {open && c.tools.map((t) => (
            <View key={t.name}>
              <Divider />
              <View style={[styles.row, styles.tool]}>
                <View style={styles.flex}>
                  <View style={styles.tags}>
                    <Text variant="bodyMedium">{t.name}</Text>
                    {t.read_only && <StatusTag label="Read-only" tone="off" />}
                  </View>
                  {!!t.description && (
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{t.description}</Text>
                  )}
                </View>
                <Switch
                  value={t.on}
                  disabled={busy === t.name}
                  accessibilityLabel={t.name}
                  testID={`connector-tool-${t.name}`}
                  onValueChange={(v) => void run(t.name, () => switchConnectorTool(hh, c.id, t.name, { on: v }), "Couldn't switch it.")}
                />
              </View>
              {t.checkin_ok && (
                <View style={[styles.row, styles.tool]}>
                  <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
                    Use in check-in: read it every hour for what's new
                  </Text>
                  <Switch
                    value={t.checkin}
                    disabled={busy === t.name}
                    accessibilityLabel={`Use ${t.name} in check-in`}
                    testID={`connector-checkin-${t.name}`}
                    onValueChange={(v) => void run(t.name, () => switchConnectorTool(hh, c.id, t.name, { checkin: v }), "Couldn't switch it.")}
                  />
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </Card>
  );
};

// AddDialog renders in Paper's Portal, at the PaperProvider, which App.tsx puts outside the
// QueryClientProvider: no query hooks here, so the screen hands in its reload.
const AddDialog = ({ hh, onAdded, onClose }: { hh: string; onAdded: () => Promise<unknown>; onClose: () => void }) => {
  const [name, setName] = useState('');
  const [url, setURL] = useState('');
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ready = name.trim() !== '' && url.trim() !== '';

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await addConnector(hh, { name: name.trim(), url: url.trim(), key: key.trim() || undefined });
      await onAdded();
      onClose();
    } catch (err) {
      setError(detailOf(err, "Couldn't add it."));
      setSaving(false);
    }
  };

  return (
    <Dialog visible onDismiss={() => !saving && onClose()}>
      <Dialog.Title>Add a connector</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text variant="bodySmall" style={styles.dialogIntro}>
            Jarvis connects to the server and lists its tools. Every tool starts on; switch off any you don't want.
          </Text>
          <TextInput label="Name" mode="outlined" value={name} onChangeText={setName} maxLength={60} testID="connector-name" />
          <TextInput
            label="Address" mode="outlined" value={url} onChangeText={setURL} autoCapitalize="none" autoCorrect={false}
            keyboardType="url" placeholder="https://notes.example.com/mcp" style={styles.field} testID="connector-url"
          />
          <HelperText type="info">The server's MCP address. One on your home network works too.</HelperText>
          <TextInput
            label="API key (optional)" mode="outlined" value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none"
            autoCorrect={false} testID="connector-key"
          />
          <HelperText type="info">Only for a server that wants a fixed key. Leave it empty when the server has a sign-in: you sign in after adding it.</HelperText>
          {!!error && <HelperText type="error" visible testID="connector-add-error">{error}</HelperText>}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onClose} disabled={saving}>Cancel</Button>
        <Button mode="contained" onPress={() => void save()} loading={saving} disabled={!ready || saving} testID="connector-add-save">Add</Button>
      </Dialog.Actions>
    </Dialog>
  );
};

/**
 * ClientDialog asks for the client id (and secret) of an app the member creates on the provider's
 * site, for a server that doesn't let Jarvis register itself. Rendered in the Portal, outside the
 * QueryClientProvider: no query hooks here.
 */
const ClientDialog = ({ name, callback, onClose, onSignIn }: {
  name: string; callback: string; onClose: () => void; onSignIn: (client: { client_id: string; client_secret?: string }) => void;
}) => {
  const [id, setID] = useState('');
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const ready = id.trim() !== '';

  return (
    <Dialog visible onDismiss={onClose}>
      <Dialog.Title>Sign in to {name}</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text variant="bodySmall" style={styles.dialogIntro}>
            This server doesn't let Jarvis register itself. Create an app (an OAuth client) on its site, then enter its client ID here.
          </Text>
          <Text variant="labelMedium">Callback address</Text>
          <Text variant="bodyMedium" selectable testID="connector-client-callback">{callback}</Text>
          <View style={styles.row}>
            <Button
              compact icon={copied ? 'check' : 'content-copy'}
              onPress={() => void Clipboard.setStringAsync(callback).then(() => setCopied(true))}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </View>
          <HelperText type="info">Give the app this address as its redirect or callback URL.</HelperText>
          <TextInput
            label="Client ID" mode="outlined" value={id} onChangeText={setID} autoCapitalize="none" autoCorrect={false}
            testID="connector-client-id"
          />
          <TextInput
            label="Client secret (optional)" mode="outlined" value={secret} onChangeText={setSecret} secureTextEntry
            autoCapitalize="none" autoCorrect={false} style={styles.field} testID="connector-client-secret"
          />
          <HelperText type="info">Only if the site gave the app one.</HelperText>
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onClose}>Cancel</Button>
        <Button
          mode="contained" disabled={!ready} testID="connector-client-sign-in"
          onPress={() => onSignIn({ client_id: id.trim(), client_secret: secret.trim() || undefined })}
        >
          Sign in
        </Button>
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
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  toggle: { flexDirection: 'row-reverse', justifyContent: 'space-between', paddingHorizontal: 8 },
  tool: { paddingHorizontal: 16, paddingVertical: 10 },
  loading: { marginTop: 32 },
  empty: { alignItems: 'center', gap: 8, marginTop: 32, paddingHorizontal: 16 },
  center: { textAlign: 'center' },
  dialogArea: { paddingHorizontal: 24, maxHeight: 460 },
  dialogIntro: { marginVertical: 8 },
  field: { marginTop: 8 },
});

export default ConnectorsScreen;
