/**
 * "Cameras away from home": the household's TURN server (jarvis-server camera-webrtc D3, W8 and
 * its 2026-12-03 follow-up). Live view and talking work on the home network; away from home the
 * phone needs a TURN server, or it falls back to a delayed view with no talking.
 *
 * The shared secret (recommended) gives every live view its own login that expires; a username
 * and password are for TURN servers without one. Secrets are write-only: the server reads them
 * back as "********", so the card only says whether they are set. Household admins only (the
 * server answers 403 to anyone else), so the screen shows it to them alone.
 */
import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import {
  type HouseholdSettings,
  TURN_KEYS,
  setHouseholdSetting,
  settingErrorMessage,
} from '../api/householdSettingsApi';

export interface TurnState {
  url: string;
  secretSet: boolean;
  username: string;
  passwordSet: boolean;
}

export const turnStateFromSettings = (s: Partial<HouseholdSettings>): TurnState => ({
  url: s['cameras.turn_url'] || '',
  secretSet: !!s['cameras.turn_secret'],
  username: s['cameras.turn_username'] || '',
  passwordSet: !!s['cameras.turn_credential'],
});

interface Props {
  householdId: string;
  state: TurnState;
  loading: boolean;
  /** Re-read the household settings (after any write, successful or not). */
  onChanged: () => Promise<void> | void;
}

const CameraTurnCard = ({ householdId, state, loading, onChanged }: Props) => {
  const theme = useTheme();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openEditor = () => {
    setUrl(state.url);
    setUsername(state.username);
    setSecret('');
    setPassword('');
    setError(null);
    setEditing(true);
  };
  const closeEditor = () => {
    setSecret('');
    setPassword('');
    setError(null);
    setEditing(false);
  };

  const nextUrl = url.trim();
  const nextUser = username.trim();
  const hasChanges = nextUrl !== state.url || nextUser !== state.username || !!secret || !!password;

  const handleSave = async () => {
    setError(null);
    if (!nextUrl) {
      setError('Enter the TURN server, such as turn:turn.example.com:3478.');
      return;
    }
    // The URL first: the server checks it, and nothing else is written if it's refused.
    const writes: Array<[(typeof TURN_KEYS)[number], string]> = [];
    if (nextUrl !== state.url) writes.push(['cameras.turn_url', nextUrl]);
    if (secret) writes.push(['cameras.turn_secret', secret]);
    if (nextUser !== state.username) writes.push(['cameras.turn_username', nextUser]);
    if (password) writes.push(['cameras.turn_credential', password]);
    setSaving(true);
    try {
      for (const [key, value] of writes) await setHouseholdSetting(householdId, key, value);
      closeEditor();
    } catch (err: unknown) {
      setError(settingErrorMessage(err, 'Could not save the TURN server.'));
    } finally {
      setSaving(false);
      await onChanged();
    }
  };

  const clearAll = async () => {
    setSaving(true);
    setError(null);
    try {
      for (const key of TURN_KEYS) await setHouseholdSetting(householdId, key, '');
      closeEditor();
    } catch (err: unknown) {
      setError(settingErrorMessage(err, 'Could not remove the TURN server.'));
    } finally {
      setSaving(false);
      await onChanged();
    }
  };

  const handleRemove = () => {
    Alert.alert(
      'Remove TURN server',
      'Away from home, the app will show cameras a few seconds behind, without talking.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: clearAll },
      ],
    );
  };

  const muted = { color: theme.colors.onSurfaceVariant };
  const login = state.secretSet
    ? 'Each live view gets its own login, valid for a day.'
    : state.passwordSet || state.username
      ? 'Signs in with a username and password.'
      : 'No shared secret or password set.';

  return (
    <Card style={styles.card} testID="turn-card">
      <Card.Content>
        <Text variant="titleMedium" style={styles.sectionTitle}>Cameras away from home</Text>
        <Text variant="bodySmall" style={[muted, { marginBottom: 12 }]}>
          Live view and talking work on your home network. To use them away from home, add a TURN
          server, such as coturn. Without one, the app shows cameras a few seconds behind and you
          can’t talk.
        </Text>

        {loading ? (
          <ActivityIndicator size="small" />
        ) : (
          <>
            <Text variant="bodyMedium" testID="turn-status">
              {state.url ? `Set up: ${state.url}. ${login}` : 'Not set up.'}
            </Text>

            {!editing && (
              <View style={[styles.row, { marginTop: 12 }]}>
                <Button testID="turn-edit" mode="contained-tonal" icon="cctv" onPress={openEditor} disabled={saving} compact>
                  {state.url ? 'Change' : 'Set up'}
                </Button>
                {!!state.url && (
                  <Button testID="turn-remove" mode="text" textColor={theme.colors.error} onPress={handleRemove}
                    loading={saving} disabled={saving} style={{ marginLeft: 8 }} compact>
                    Remove
                  </Button>
                )}
              </View>
            )}

            {editing && (
              <View style={{ marginTop: 12 }}>
                <TextInput testID="turn-url-input" mode="outlined" dense label="TURN server" value={url}
                  onChangeText={setUrl} placeholder="turn:turn.example.com:3478" autoCapitalize="none"
                  autoCorrect={false} keyboardType="url" style={styles.input} />
                <TextInput testID="turn-secret-input" mode="outlined" dense label="Shared secret" value={secret}
                  onChangeText={setSecret} placeholder={state.secretSet ? 'Leave blank to keep the current one' : undefined}
                  secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input} />
                <HelperText type="info" visible>
                  coturn’s static-auth-secret. Each live view then gets its own login, valid for a day.
                </HelperText>
                <Text variant="bodySmall" style={[muted, { marginVertical: 8 }]}>
                  Or, for a TURN server without a shared secret, a username and password. Every phone
                  that opens a live view can read this password.
                </Text>
                <TextInput testID="turn-username-input" mode="outlined" dense label="Username" value={username}
                  onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} style={styles.input} />
                <TextInput testID="turn-password-input" mode="outlined" dense label="Password" value={password}
                  onChangeText={setPassword} placeholder={state.passwordSet ? 'Leave blank to keep the current one' : undefined}
                  secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input} />
                {error && (
                  <HelperText type="error" visible testID="turn-error">{error}</HelperText>
                )}
                <View style={[styles.row, { justifyContent: 'flex-end' }]}>
                  <Button testID="turn-cancel" onPress={closeEditor} disabled={saving} compact>Cancel</Button>
                  <Button testID="turn-save" mode="contained-tonal" onPress={handleSave} loading={saving}
                    disabled={saving || !hasChanges} style={{ marginLeft: 8 }} compact>
                    Save
                  </Button>
                </View>
              </View>
            )}

            {!editing && error && (
              <HelperText type="error" visible testID="turn-error">{error}</HelperText>
            )}
          </>
        )}
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: 16 },
  sectionTitle: { fontWeight: '600', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { marginBottom: 8 },
});

export default CameraTurnCard;
