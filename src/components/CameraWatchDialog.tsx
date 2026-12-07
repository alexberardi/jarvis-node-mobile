/**
 * What Jarvis watches for on one camera (household admins): "People and vehicles", the porch feed
 * (jarvis-server docs/cc/porch-feed.md), and "Recognise faces" (docs/cc/faces.md), which needs
 * the porch feed and the household's facial recognition. The camera's areas go back as read.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Dialog, HelperText, Portal, Switch, Text, useTheme } from 'react-native-paper';

import { getFaces, getPorch, type PorchConfig, putPorch } from '../api/facesApi';
import { settingErrorMessage } from '../api/householdSettingsApi';

interface Props {
  visible: boolean;
  householdId: string;
  deviceId: string;
  onDismiss: () => void;
}

const CameraWatchDialog = ({ visible, householdId, deviceId, onDismiss }: Props) => {
  const theme = useTheme();
  const [cfg, setCfg] = useState<PorchConfig | null>(null);
  const [householdFaces, setHouseholdFaces] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    Promise.all([getPorch(householdId, deviceId), getFaces(householdId)])
      .then(([p, f]) => {
        setCfg(p);
        setHouseholdFaces(f.enabled);
      })
      .catch((err) => setError(settingErrorMessage(err, 'Could not load the camera’s settings.')));
  }, [visible, householdId, deviceId]);

  const save = async (change: Partial<PorchConfig>) => {
    if (!cfg) return;
    setBusy(true);
    setError(null);
    try {
      setCfg(await putPorch(householdId, deviceId, { ...cfg, ...change }));
    } catch (err) {
      setError(settingErrorMessage(err, 'Could not save the camera.'));
    } finally {
      setBusy(false);
    }
  };

  const muted = { color: theme.colors.onSurfaceVariant };
  const facesOff = !householdFaces || !cfg?.enabled;
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} testID="camera-watch">
        <Dialog.Title>What Jarvis watches for</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodySmall" style={[muted, styles.gap]}>Video is looked at on your Jarvis server and never sent anywhere else.</Text>
          {!cfg && !error && <ActivityIndicator />}
          {cfg && (
            <>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Text variant="bodyLarge">People and vehicles</Text>
                  <Text variant="bodySmall" style={muted}>When the camera sees movement, Jarvis keeps track of who and what came by.</Text>
                </View>
                <Switch testID="camera-watch-porch" value={cfg.enabled} disabled={busy} onValueChange={(on) => void save({ enabled: on })} />
              </View>
              <View style={[styles.row, { marginTop: 16 }]}>
                <View style={styles.flex}>
                  <Text variant="bodyLarge">Recognise faces</Text>
                  <Text variant="bodySmall" style={muted}>
                    {!householdFaces
                      ? 'Turn on facial recognition for the household first, under Household.'
                      : !cfg.enabled
                        ? 'Needs People and vehicles on.'
                        : 'Names members and guests who come to this camera.'}
                  </Text>
                </View>
                <Switch
                  testID="camera-watch-faces"
                  value={cfg.faces ?? false}
                  disabled={busy || (facesOff && !cfg.faces)}
                  onValueChange={(on) => void save({ faces: on })}
                />
              </View>
            </>
          )}
          {error && <HelperText type="error" visible>{error}</HelperText>}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>Done</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  gap: { marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, marginRight: 8 },
});

export default CameraWatchDialog;
