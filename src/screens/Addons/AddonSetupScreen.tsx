import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Dialog, HelperText, Portal, RadioButton, Switch, Text, TextInput, useTheme } from 'react-native-paper';

import { listAccounts, signOutAccount, type Account } from '../../api/accountsApi';
import {
  checkAddon,
  getAddonSetup,
  saveAddonValues,
  type AddonCheckOk,
  type AddonSetupOk,
  type OwnSignIn,
  type SealedValues,
  type SetupField,
} from '../../api/addonSetupApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { getNode, type NodeInfo } from '../../api/nodeApi';
import { useAuth } from '../../auth/AuthContext';
import { Problem, SetupScreen } from '../../components/SetupScreen';
import { useAccountSignIn } from '../../hooks/useAccountSignIn';
import type { RootStackParamList } from '../../navigation/types';
import { NodeKeyChangedError, trustNodeKey } from '../../services/nodeKeyPin';
import {
  fieldLabel,
  hintOf,
  isGmail,
  missing,
  optionsOf,
  pick,
  signInState,
  toSave,
  usesSignIn,
  valueOf,
  visibleFields,
  type Edits,
} from '../../utils/addonSetup';
import { nodeDisplayName } from '../../utils/nodeKind';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long a change waits for its device, and how often it is asked again (as the web page). */
const APPLY_TRIES = 5;
const APPLY_EVERY_MS = 2_000;

/** An add-on's client ID setting whose sign-in it declares only once set (the web's DASHBOARD). */
const CLIENT_ID_OF: Record<string, { provider: string; name: string }> = { SPOTIFY_CLIENT_ID: { provider: 'spotify', name: 'Spotify' } };

/** connected: a request to the node would be answered now (jarvisd's `connected`, else `online`). */
const isConnected = (n: NodeInfo | undefined) => (n?.connected ?? n?.online) === true;

type Outcome = AddonCheckOk | { ok: false; error: string };

/**
 * AddonSetupScreen is an add-on's Secrets page on the phone (jarvis-server docs/SETUP-PARITY.md,
 * build item 8), the same page as the web's /addons/{node}/{package} with the same words: Sign in,
 * Passwords and keys, Choices, one Save that seals the values to the node's pinned key, then a real
 * check before it says the add-on is ready.
 */
const AddonSetupScreen = () => {
  const { nodeId, pkg } = useRoute<RouteProp<RootStackParamList, 'AddonSetup'>>().params;
  const nodeQ = useQuery({
    queryKey: ['node', nodeId],
    queryFn: () => getNode(nodeId),
    refetchInterval: (q) => (isConnected(q.state.data) ? 30_000 : 3_000),
    retry: false,
  });
  if (!nodeQ.data) {
    return (
      <SetupScreen title="Add-on" testID="addon-setup">
        {nodeQ.isError ? (
          <Problem say={settingErrorMessage(nodeQ.error, 'Couldn’t load your devices.')} onPress={() => void nodeQ.refetch()} />
        ) : (
          <ActivityIndicator style={styles.loading} />
        )}
      </SetupScreen>
    );
  }
  return <AddonSetup key={`${nodeId}/${pkg}`} node={nodeQ.data} pkg={pkg} />;
};

function AddonSetup({ node, pkg }: { node: NodeInfo; pkg: string }) {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const navigation = useNavigation<Nav>();
  const qc = useQueryClient();
  const { state } = useAuth();
  const user = state.user;
  const hh = node.household_id ?? state.activeHouseholdId ?? '';
  const nodeName = nodeDisplayName(node);
  const online = isConnected(node);
  const role = state.households.find((h) => h.id === hh)?.role;
  /** A household admin, or a superuser (the computer refuses anyone else's household-wide write). */
  const admin = Boolean(user?.is_superuser) || role === 'admin';
  /** Household-wide settings (Spotify's client ID) are an admin's; each person sets their own. */
  const forMe = (f: SetupField) => admin || f.scope === 'user';

  const [edits, setEdits] = useState<Edits>({});
  // The choices other fields follow, sent so those show before anything is saved. Never a secret.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [keyChanged, setKeyChanged] = useState<NodeKeyChangedError | null>(null);
  const [signInError, setSignInError] = useState('');
  const [leaving, setLeaving] = useState<Account | null>(null);

  const setupQ = useQuery({
    queryKey: ['addon-setup', node.node_id, pkg, draft],
    queryFn: () => getAddonSetup(node.node_id, pkg, draft),
    enabled: online,
    placeholderData: keepPreviousData,
    // Just installed or just back online: it answers a moment later.
    refetchInterval: (q) => (q.state.data && !q.state.data.ok ? 5_000 : false),
    retry: false,
  });
  const setup = setupQ.data?.ok ? setupQ.data : undefined;
  const hasShared = Boolean(setup?.sign_ins.length);
  const own = setup?.own_sign_ins ?? [];
  // An add-on declares its own sign-in only once its client ID is set (Spotify): until then, say who sets it.
  const unset = (setup?.fields ?? []).flatMap((f) => (CLIENT_ID_OF[f.key] && !own.some((o) => o.provider === CLIENT_ID_OF[f.key].provider) ? [CLIENT_ID_OF[f.key]] : []));
  const hasSignIns = hasShared || own.length > 0 || unset.length > 0;
  const accounts = useQuery({ queryKey: ['accounts', hh], queryFn: () => listAccounts(hh), enabled: hasShared && !!hh, retry: false });

  /** seal saves values on the device, or throws. */
  async function seal(values: SealedValues): Promise<string> {
    if (!node.public_key) throw new Error(`${nodeName} can’t take settings from here yet. Update Jarvis on it, then try again.`);
    if (!user) throw new Error('Sign in to Jarvis again.');
    return saveAddonValues({ nodeId: node.node_id, publicKey: node.public_key, fingerprint: node.key_fingerprint }, pkg, Number(user.id), values);
  }

  /** check asks until the device has the change (it may be fetching it), then says how the add-on did. */
  async function check(requestId?: string): Promise<Outcome> {
    for (let i = 1; ; i++) {
      const r = await checkAddon(node.node_id, pkg, requestId);
      if (!r.ok || r.state !== 'waiting' || i === APPLY_TRIES) return r;
      await wait(APPLY_EVERY_MS);
    }
  }

  /** run saves values and says how the add-on did. */
  async function run(values: SealedValues) {
    setBusy(true);
    setOutcome(null);
    try {
      const requestId = Object.keys(values).length > 0 ? await seal(values) : undefined;
      const r = await check(requestId);
      setOutcome(r);
      if (r.ok && r.state !== 'refused' && r.state !== 'waiting') {
        // Saved, so the page reads it back from the device before it lets go of what was typed.
        await qc.fetchQuery({ queryKey: ['addon-setup', node.node_id, pkg, {}], queryFn: () => getAddonSetup(node.node_id, pkg, {}), staleTime: 0 });
        const rest = <T,>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k]) => !(k in values)));
        setEdits(rest);
        setDraft(rest);
      }
    } catch (err) {
      if (err instanceof NodeKeyChangedError) setKeyChanged(err);
      else setOutcome({ ok: false, error: err instanceof Error && !('response' in err) ? err.message : settingErrorMessage(err, 'Could not save. Try again.') });
    } finally {
      setBusy(false);
    }
  }

  async function afterSignIn() {
    const list = await accounts.refetch();
    void setupQ.refetch();
    const providers = setup?.sign_ins.map((s) => s.provider) ?? [];
    // Signed in just now, so say whether that was all it needed.
    if (setup && list.data?.some((a) => providers.includes(a.provider) && signInState(pkg, a) === 'connected') && Object.keys(toSave(setup.fields, edits)).length === 0) void run({});
  }
  const { signIn, signingIn, linkDialog } = useAccountSignIn(hh, setSignInError, afterSignIn);

  /** connect picks this sign-in in the add-on's settings first: only then does it ask for its permissions. */
  async function connect(s: AddonSetupOk, a: Account) {
    const setting = s.sign_ins.find((x) => x.provider === a.provider)?.setting;
    const field = setting && s.fields.find((f) => f.key === setting.key);
    const gmail = isGmail(pkg, a.provider);
    if (setting && field && field.value !== setting.value) {
      setBusy(true);
      try {
        const r = await check(await seal({ [setting.key]: setting.value }));
        if (!r.ok) throw new Error(r.error);
        if (r.state === 'refused' || r.state === 'waiting') throw new Error(r.message || `${nodeName} hasn’t taken the change yet. Try again.`);
        const asks = async () => {
          const x = (await listAccounts(hh)).find((y) => y.provider === a.provider);
          return Boolean(gmail ? x?.gmail_connectable : x?.package_scopes?.some((y) => y.package === pkg));
        };
        // The device tells jarvisd what the add-on now asks for. Without it, the sign-in still goes ahead.
        for (let i = 0; i < 7 && !(await asks()); i++) await wait(APPLY_EVERY_MS);
        setEdits((e) => ({ ...e, [setting.key]: setting.value }));
        setDraft((d) => ({ ...d, [setting.key]: setting.value }));
      } catch (err) {
        if (err instanceof NodeKeyChangedError) setKeyChanged(err);
        else setSignInError(err instanceof Error ? err.message : `Couldn't start the ${a.label} sign-in.`);
        return;
      } finally {
        setBusy(false);
      }
    }
    await signIn(a, gmail ? 'email' : undefined);
  }

  async function signOut() {
    const a = leaving;
    if (!a) return;
    setLeaving(null);
    setOutcome(null);
    try {
      await signOutAccount(hh, a.provider);
    } catch (err) {
      setSignInError(settingErrorMessage(err, `Couldn't sign out of ${a.label}.`));
    }
    void accounts.refetch();
  }

  const edit = (key: string, value: string | null) => {
    setOutcome(null);
    setErrors((e) => e.filter((k) => k !== key));
    setEdits((e) => {
      if (value !== '' || setup?.fields.find((f) => f.key === key)?.is_sensitive !== true) return { ...e, [key]: value };
      // An emptied password field means "leave it", not "remove it".
      const rest = { ...e };
      delete rest[key];
      return rest;
    });
  };
  const choose = (f: SetupField, value: string) => {
    const changes = pick(f, value);
    setOutcome(null);
    setErrors([]);
    setEdits((e) => ({ ...e, ...changes }));
    setDraft((d) => ({ ...d, ...changes }));
  };

  function onSave() {
    if (!setup) return;
    const lacking = missing(setup.fields, edits).filter((k) => setup.fields.some((f) => f.key === k && forMe(f)));
    setErrors(lacking);
    if (lacking.length > 0) {
      setOutcome({ ok: false, error: 'Fill in what’s missing first.' });
      return;
    }
    void run(toSave(setup.fields, edits));
  }

  const title = setup?.title || pkg;
  let body: React.ReactNode;
  if (!online) {
    body = (
      <Card mode="outlined" style={styles.card} testID="addon-waiting">
        <Card.Content style={styles.gap}>
          <View style={styles.row}>
            <ActivityIndicator size="small" />
            <Text variant="bodyLarge">Waiting for {nodeName} to come online</Text>
          </View>
          <Text variant="bodySmall" style={muted}>Turn it on and check that it is on your network. This page carries on by itself.</Text>
        </Card.Content>
      </Card>
    );
  } else if (setupQ.isError) {
    body = <Problem say={settingErrorMessage(setupQ.error, 'Couldn’t load this add-on.')} onPress={() => void setupQ.refetch()} />;
  } else if (setupQ.data && !setupQ.data.ok) {
    body = (
      <Problem
        say={`${setupQ.data.code === 'no_answer' ? `${nodeName} didn't answer` : `${pkg} isn't ready on ${nodeName}`}. ${setupQ.data.error}`}
        onPress={() => void setupQ.refetch()}
      />
    );
  } else if (!setup) {
    body = <ActivityIndicator style={styles.loading} />;
  } else {
    const visible = visibleFields(setup.fields, edits);
    const shown = visible.filter(forMe);
    const adminOnly = visible.length - shown.length;
    const secrets = shown.filter((f) => f.is_sensitive);
    const choices = shown.filter((f) => !f.is_sensitive);
    const field = (f: SetupField) => ({ field: f, edits, disabled: busy, onEdit: edit, error: errors.includes(f.key) ? 'This is needed.' : undefined });
    body = (
      <>
        {hasSignIns && (
          <Card mode="outlined" style={styles.card} testID="addon-sign-in">
            <Card.Title title="Sign in" titleVariant="titleMedium" />
            <Card.Content style={styles.gap}>
              {own.map((o) => (
                <OwnSignInRow key={o.provider} signIn={o} nodeName={nodeName} disabled={busy}
                  onSignIn={() => navigation.navigate('Main', { screen: 'HouseholdTab', params: { screen: 'NodeSettings', params: { nodeId: node.node_id, room: node.room, tab: 'integrations' } } })} />
              ))}
              {unset.map((d) => (
                <View key={d.provider} testID={`addon-unset-${d.provider}`}>
                  <Text variant="titleSmall">{d.name}</Text>
                  <Text variant="bodySmall" style={muted}>
                    {admin
                      ? `Put the ${d.name} client ID in below first (the steps are beside it on this add-on's page in Jarvis on the web), then sign in there.`
                      : `An admin has to set up ${d.name} for this home before you can sign in.`}
                  </Text>
                </View>
              ))}
              {!hasShared ? null : accounts.isError ? (
                <Problem say={settingErrorMessage(accounts.error, 'Couldn’t check your sign-ins.')} onPress={() => void accounts.refetch()} />
              ) : !accounts.data ? (
                <ActivityIndicator />
              ) : (
                setup.sign_ins.flatMap((s) => {
                  const a = accounts.data.find((x) => x.provider === s.provider);
                  if (!a) return [];
                  return [
                    <SignInRow key={s.provider} pkg={pkg} title={title} account={a} used={usesSignIn(setup, s.provider, edits)}
                      disabled={busy || signingIn !== null} loading={signingIn === a.provider}
                      onConnect={() => void connect(setup, a)} onSignOut={() => setLeaving(a)}
                      onUse={() => {
                        const f = setup.fields.find((x) => x.key === s.setting?.key);
                        if (f && s.setting) choose(f, s.setting.value);
                      }} />,
                  ];
                })
              )}
              {!!signInError && <HelperText type="error" visible testID="addon-sign-in-error">{signInError}</HelperText>}
            </Card.Content>
          </Card>
        )}
        {secrets.length > 0 && (
          <Card mode="outlined" style={styles.card} testID="addon-passwords">
            <Card.Title title="Passwords and keys" titleVariant="titleMedium" />
            <Card.Content style={styles.gap}>
              {secrets.map((f) => <SecretField key={f.key} {...field(f)} />)}
            </Card.Content>
          </Card>
        )}
        {choices.length > 0 && (
          <Card mode="outlined" style={styles.card} testID="addon-choices">
            <Card.Title title="Choices" titleVariant="titleMedium" />
            <Card.Content style={styles.gap}>
              {choices.map((f) => <ChoiceField key={f.key} {...field(f)} onPick={choose} />)}
            </Card.Content>
          </Card>
        )}
        {adminOnly > 0 && <Text variant="bodySmall" style={muted}>An admin sets up the rest of {title} for the whole home.</Text>}
        {!hasSignIns && shown.length === 0 && adminOnly === 0 && (
          <Card mode="outlined" style={styles.card}>
            <Card.Title title="Nothing to fill in" titleVariant="titleSmall" />
            <Card.Content><Text variant="bodyMedium">{title} works without a sign-in, a password or a choice.</Text></Card.Content>
          </Card>
        )}
        {keyChanged && (
          <KeyChanged error={keyChanged} nodeName={nodeName}
            onTrust={() => void trustNodeKey(keyChanged.nodeId, keyChanged.offered).then(() => setKeyChanged(null))}
            onCancel={() => setKeyChanged(null)} />
        )}
        <OutcomeNote outcome={outcome} title={title} example={setup.example} nodeName={nodeName} busy={busy} onAgain={() => void run({})} />
      </>
    );
  }

  const ready = online && !!setup;
  return (
    <SetupScreen
      title={title}
      intro={`Set up ${title}. Jarvis keeps these on ${nodeName} only.`}
      testID="addon-setup"
      footer={ready ? (
        <View style={styles.gap}>
          <Button mode="contained" onPress={onSave} loading={busy} disabled={busy || setupQ.isPlaceholderData || !!keyChanged} testID="addon-save">
            Save
          </Button>
          <Text variant="bodySmall" style={muted} testID="addon-status">
            {busy ? `Saving on ${nodeName} and trying ${title}…` : node.key_fingerprint ? `Only ${nodeName} can open what you save. Its key: ${node.key_fingerprint}.` : ''}
          </Text>
        </View>
      ) : undefined}
    >
      {body}
      <Portal>
        {linkDialog}
        <Dialog visible={!!leaving} onDismiss={() => setLeaving(null)}>
          <Dialog.Title>Sign out of {leaving?.label}?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Every add-on that uses this sign-in stops working for you until you sign in again.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setLeaving(null)}>Stay signed in</Button>
            <Button textColor={theme.colors.error} onPress={() => void signOut()} testID="addon-sign-out-confirm">Sign out</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SetupScreen>
  );
}

interface FieldProps {
  field: SetupField;
  edits: Edits;
  disabled: boolean;
  error?: string;
  onEdit: (key: string, value: string | null) => void;
}

/** SecretField is a password or key: never shown back; a set one says "Set". */
function SecretField({ field: f, edits, disabled, error, onEdit }: FieldProps) {
  const removing = edits[f.key] === null;
  const hint = error ?? hintOf(f);
  return (
    <View testID={`addon-field-${f.key}`}>
      <TextInput
        mode="outlined"
        label={f.is_set && !removing ? `${fieldLabel(f)} (Set)` : fieldLabel(f)}
        placeholder={removing ? 'Removed when you save' : f.is_set ? 'Type a new one to change it' : undefined}
        value={edits[f.key] ?? ''}
        onChangeText={(v) => onEdit(f.key, v)}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled && !removing}
        error={!!error}
        testID={`addon-input-${f.key}`}
      />
      {!!hint && <HelperText type={error ? 'error' : 'info'} visible>{hint}</HelperText>}
      {f.is_set && !f.required && (
        <Button compact style={styles.start} disabled={disabled} onPress={() => onEdit(f.key, removing ? '' : null)}
          accessibilityLabel={`${removing ? 'Keep' : 'Remove'} ${fieldLabel(f)}`} testID={`addon-remove-${f.key}`}>
          {removing ? 'Keep' : 'Remove'}
        </Button>
      )}
    </View>
  );
}

/** ChoiceField is a setting that isn't secret: a picker of the real options where there are any, else text. */
function ChoiceField({ field: f, edits, disabled, error, onEdit, onPick }: FieldProps & { onPick: (f: SetupField, value: string) => void }) {
  const theme = useTheme();
  const label = fieldLabel(f);
  const value = valueOf(f, edits);
  const hint = error ?? hintOf(f);
  if (f.value_type === 'bool') {
    return (
      <View style={styles.row} testID={`addon-field-${f.key}`}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyLarge">{label}</Text>
          {!!hint && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{hint}</Text>}
        </View>
        <Switch value={value.toLowerCase() === 'true'} disabled={disabled} onValueChange={(on) => onEdit(f.key, String(on))}
          accessibilityLabel={label} testID={`addon-input-${f.key}`} />
      </View>
    );
  }
  // shortcut: a "user" choice (one household member) is typed as text here; the web lists the members.
  const options = optionsOf(f);
  if (options) {
    const all = f.required && value ? options : [{ value: '', label: 'Not set' }, ...options];
    return (
      <View testID={`addon-field-${f.key}`}>
        <Text variant="bodyLarge">{label}</Text>
        <RadioButton.Group value={value} onValueChange={(v) => !disabled && onPick(f, v)}>
          {all.map((o) => (
            <RadioButton.Item key={o.value} label={o.label} value={o.value} disabled={disabled} mode="android"
              style={styles.option} testID={`addon-option-${f.key}-${o.value}`} />
          ))}
        </RadioButton.Group>
        {!!hint && <HelperText type={error ? 'error' : 'info'} visible>{hint}</HelperText>}
      </View>
    );
  }
  return (
    <View testID={`addon-field-${f.key}`}>
      <TextInput
        mode="outlined"
        label={label}
        value={value}
        onChangeText={(v) => onEdit(f.key, v)}
        keyboardType={f.value_type === 'int' ? 'numeric' : 'default'}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled}
        error={!!error}
        testID={`addon-input-${f.key}`}
      />
      {!!hint && <HelperText type={error ? 'error' : 'info'} visible>{hint}</HelperText>}
    </View>
  );
}

/** SignInRow is one shared sign-in's button on the page, for the person on it (the web's AddonSignInRow). */
function SignInRow({ pkg, title, account: a, used, disabled, loading, onConnect, onUse, onSignOut }: {
  pkg: string; title: string; account: Account; used: boolean; disabled: boolean; loading: boolean;
  onConnect: () => void; onUse: () => void; onSignOut: () => void;
}) {
  const theme = useTheme();
  const st = signInState(pkg, a);
  const name = isGmail(pkg, a.provider) ? 'Gmail' : a.label;
  const again = st === 'needs-more' && !isGmail(pkg, a.provider);
  const who = a.email || `your ${a.label} account`;
  let line: string;
  if (st === 'connected') line = used ? `Connected as ${who}` : `Signed in as ${who}, not used by ${title}`;
  else if (again) line = `Sign in again: ${title} needs more access`;
  else if (st === 'not-ready') line = `Signing in with ${a.label} isn’t set up on this Jarvis yet.`;
  else line = `${a.label} asks you to approve. Jarvis never sees your ${a.label} password.`;
  return (
    <View testID={`addon-signin-${a.provider}`}>
      <Text variant="titleSmall">{name}</Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{line}</Text>
      <View style={styles.actions}>
        {st === 'connected' && !used && <Button compact disabled={disabled} onPress={onUse}>Use {name}</Button>}
        {(st === 'signed-out' || st === 'needs-more') && (
          <Button mode="contained" compact disabled={disabled} loading={loading} onPress={onConnect} testID={`addon-connect-${a.provider}`}>
            {again ? 'Sign in again' : `Connect ${name}`}
          </Button>
        )}
        {a.signed_in && (
          <Button compact disabled={disabled} onPress={onSignOut} accessibilityLabel={`Sign out of ${a.label}`} testID={`addon-sign-out-${a.provider}`}>
            Sign out
          </Button>
        )}
      </View>
    </View>
  );
}

/**
 * OwnSignInRow is the add-on's own sign-in (A15). One that needs this app (a client secret or a local
 * discovery: Home Assistant) signs in from the node's add-on settings, as before; one a browser can do
 * (Spotify) comes back to the web page's address, so it is done there.
 */
function OwnSignInRow({ signIn: s, nodeName, disabled, onSignIn }: { signIn: OwnSignIn; nodeName: string; disabled: boolean; onSignIn: () => void }) {
  const theme = useTheme();
  const name = s.friendly_name || s.provider;
  const line = s.signed_in
    ? `Signed in on ${nodeName}. Each computer with this add-on has its own sign-in.`
    : s.browser
      ? `Sign in to ${name} from this add-on's page in Jarvis on the web. Only ${nodeName} keeps the sign-in.`
      : `${name} asks you to approve. Jarvis never sees your ${name} password, and only ${nodeName} keeps the sign-in.`;
  return (
    <View testID={`addon-own-${s.provider}`}>
      <Text variant="titleSmall">{name}</Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{line}</Text>
      {!s.browser && (
        <View style={styles.actions}>
          <Button mode={s.signed_in ? 'outlined' : 'contained'} compact disabled={disabled} onPress={onSignIn} testID={`addon-own-connect-${s.provider}`}>
            {s.signed_in ? 'Sign in again' : `Connect ${name}`}
          </Button>
        </View>
      )}
    </View>
  );
}

/** KeyChanged: the node's key is not the one this phone pinned, so nothing was saved. */
function KeyChanged({ error, nodeName, onTrust, onCancel }: { error: NodeKeyChangedError; nodeName: string; onTrust: () => void; onCancel: () => void }) {
  const theme = useTheme();
  return (
    <Card mode="outlined" style={[styles.card, { borderColor: theme.colors.error }]} testID="addon-key-changed">
      <Card.Title title={`${nodeName}'s key changed`} titleVariant="titleMedium" titleStyle={{ color: theme.colors.error }} />
      <Card.Content style={styles.gap}>
        <Text variant="bodyMedium">
          Nothing was saved. This phone only sends {nodeName} what its own key can open, and the key Jarvis gives now is not the one it knew.
          That is expected only if {nodeName} was set up again (signed out, reset or reinstalled).
        </Text>
        <Text variant="bodySmall" testID="addon-key-was">Its key was: {error.pinned.fingerprint || 'unknown'}</Text>
        <Text variant="bodySmall" testID="addon-key-now">Its key is now: {error.offered.fingerprint || 'unknown'}</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          Check the new words on {nodeName}'s page in Jarvis on the web, or on {nodeName} itself, before you trust it.
        </Text>
      </Card.Content>
      <Card.Actions>
        <Button onPress={onCancel}>Not now</Button>
        <Button mode="contained" buttonColor={theme.colors.error} onPress={onTrust} testID="addon-key-trust">Trust the new key</Button>
      </Card.Actions>
    </Card>
  );
}

/** OutcomeNote is what Save found. "Ready" is only ever said after a check that passed. */
function OutcomeNote({ outcome, title, example, nodeName, busy, onAgain }: {
  outcome: Outcome | null; title: string; example?: string; nodeName: string; busy: boolean; onAgain: () => void;
}) {
  const theme = useTheme();
  if (!outcome || busy) return null;
  const note = (head: string, tone: 'ok' | 'bad' | 'plain', children?: React.ReactNode) => (
    <Card mode="outlined" style={[styles.card, tone === 'bad' && { borderColor: theme.colors.error }]} testID="addon-outcome">
      <Card.Title title={head} titleVariant="titleSmall" titleStyle={tone === 'bad' ? { color: theme.colors.error } : tone === 'ok' ? { color: theme.colors.primary } : undefined} />
      {children ? <Card.Content style={styles.gap}>{children}</Card.Content> : null}
    </Card>
  );
  if (!outcome.ok) return note('That didn’t work', 'bad', <Text variant="bodyMedium">{outcome.error}</Text>);
  switch (outcome.state) {
    case 'ready':
      return note(`${title} is ready.`, 'ok', example ? <Text variant="bodyMedium">{`Try: “${example}”.`}</Text> : undefined);
    case 'failed':
      return note(`${title} isn’t working yet.`, 'bad', (
        <>
          {!!outcome.message && <Text variant="bodyMedium">{outcome.message}</Text>}
          <Text variant="bodyMedium">Your changes are saved. Fix what it says, or check again.</Text>
          <Button compact mode="outlined" style={styles.start} onPress={onAgain} testID="addon-check-again">Check again</Button>
        </>
      ));
    case 'refused':
      return note('Nothing was saved', 'bad', <Text variant="bodyMedium">{outcome.message || `${nodeName} refused the change.`}</Text>);
    case 'waiting':
      return note(`${nodeName} hasn’t taken the change yet`, 'plain', <Text variant="bodyMedium">It takes it when it is back. Press Save to try again now.</Text>);
    default:
      return note('Saved', 'plain', <Text variant="bodyMedium">Jarvis can’t check {title} by itself. Ask it for something to see that it works.</Text>);
  }
}

const styles = StyleSheet.create({
  card: { marginTop: 16 },
  gap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  start: { alignSelf: 'flex-start' },
  option: { paddingVertical: 2 },
  loading: { marginTop: 32 },
});

export default AddonSetupScreen;
