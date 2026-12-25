import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, HelperText, List, Text, TextInput, useTheme } from 'react-native-paper';

import { getSmartHomeConfig, listDevices } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import CameraWatchDialog from '../../components/CameraWatchDialog';
import { Advanced, SayIt } from '../../components/SayIt';
import { NeedsAddons, Problem, SetupScreen } from '../../components/SetupScreen';
import type { DevicesStackParamList } from '../../navigation/types';
import { encryptAndPushConfig } from '../../services/configPushService';
import {
  ADDRESS_HINT,
  cameraFor,
  cameraPassword,
  defaultNode,
  detailOf,
  parseLANAddress,
  readNodeCredentials,
  scanAndImport,
  technicalLine,
} from '../../services/deviceSetup';
import type { DeviceListItem } from '../../types/SmartHome';

type Props = NativeStackScreenProps<DevicesStackParamList, 'CameraAdd'>;

/**
 * CameraAddScreen is the "Found a doorbell" board (simple setup 5a): a found camera, or one typed
 * by address. Its password is asked for when the camera's add-on is installed and has one to set;
 * then a device scan brings the camera in.
 */
const CameraAddScreen = ({ navigation, route }: Props) => {
  const given = route.params?.camera;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const qc = useQueryClient();
  const auth = useAuth().state;
  const hh = auth.activeHouseholdId ?? '';
  const isAdmin = auth.households.find((h) => h.id === hh)?.role === 'admin';
  const config = useQuery({ queryKey: ['smartHomeConfig', hh], queryFn: () => getSmartHomeConfig(hh), enabled: !!hh });
  const node = config.data && defaultNode(config.data);
  const addons = useQuery({
    queryKey: ['nodeCredentials', hh, node?.node_id],
    queryFn: () => readNodeCredentials(hh, node!.node_id),
    enabled: !!node && !!given,
    gcTime: 0,
  });
  const secret = given && cameraPassword(addons.data ?? null, given.name);
  const thing = given && /door ?bell/i.test(given.name) ? 'doorbell' : 'camera';

  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ say: string; detail: string }>();
  const [cameras, setCameras] = useState<DeviceListItem[]>();
  const [watching, setWatching] = useState<DeviceListItem | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const add = async () => {
    const host = given ? given.address : parseLANAddress(address)?.host;
    if (!host) {
      setAddressError(ADDRESS_HINT);
      return;
    }
    if (!config.data) return;
    if (!node) {
      setProblem({ say: 'No Jarvis speaker is online to look for cameras. Turn one on, then try again.', detail: 'no node online' });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setProblem(undefined);
    setCameras(undefined);
    try {
      if (secret && password) await encryptAndPushConfig(node.node_id, 'settings:secrets', { [secret.key]: password });
      const pick = cameraFor(host);
      const r = await scanAndImport(hh, config.data, signal, pick);
      const ids = new Set(r.found.filter((d) => pick(d, r.found)).map((d) => d.entity_id));
      const all = await listDevices(hh);
      if (signal.aborted) return;
      qc.setQueryData(['devices', hh], all);
      setCameras(all.filter((d) => d.domain === 'camera' && ids.has(d.entity_id)));
    } catch (err) {
      if (!signal.aborted) {
        setProblem({ say: `Jarvis couldn't add the ${thing}. Check it's on, then try again.`, detail: detailOf(err) });
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const added = !!cameras?.length;
  return (
    <SetupScreen
      title={given ? `Found a ${thing}` : 'Add a camera'}
      intro="Jarvis adds it so you can watch it and hear when something happens."
      testID="camera-add"
      footer={added
        ? <Button mode="contained" testID="camera-done" onPress={() => navigation.popToTop()}>Done</Button>
        : (
          <Button mode="contained" testID="camera-add-button" loading={busy} disabled={busy || !config.data || (!given && !address.trim())}
            onPress={() => void add()}>
            Add {thing}
          </Button>
        )}
    >
      {given ? (
        <Card mode="outlined">
          <List.Item title={given.name} titleNumberOfLines={2} description={given.service === 'by hand' ? 'Added by hand' : 'On your Wi-Fi'}
            left={(l) => <List.Icon {...l} icon="doorbell-video" color={theme.colors.primary} />} />
        </Card>
      ) : (
        <View>
          <TextInput mode="outlined" label="The camera's address" placeholder="192.168.1.20" value={address} disabled={busy}
            autoCapitalize="none" autoCorrect={false} error={!!addressError} testID="camera-address"
            onChangeText={(t) => { setAddress(t); setAddressError(''); }} />
          <HelperText type={addressError ? 'error' : 'info'} visible>
            {addressError || "Find it in the camera's own app or your router."}
          </HelperText>
        </View>
      )}
      {secret && !added && (
        <View>
          <TextInput mode="outlined" label={`The ${thing}'s password`} value={password} onChangeText={setPassword} disabled={busy}
            secureTextEntry autoCapitalize="none" autoCorrect={false} testID="camera-password" />
          <HelperText type="info" visible>The one you made in the {secret.brand} app.</HelperText>
        </View>
      )}

      {config.isError && <Problem testID="camera-config-error" say="Couldn't get your home's settings." onPress={() => void config.refetch()} />}
      {busy && (
        <View style={styles.busy} testID="camera-busy">
          <ActivityIndicator size="small" />
          <Text style={[muted, styles.flex]}>Looking for your {thing}. This can take up to two minutes…</Text>
        </View>
      )}
      {problem && <Problem testID="camera-problem" say={problem.say} onPress={() => void add()} />}

      {cameras?.map((c) => (
        <Card key={c.id} mode="outlined" testID={`camera-added-${c.entity_id}`}>
          <Card.Content style={styles.added}>
            <Text variant="titleMedium">{c.name} is in Jarvis</Text>
            <View style={styles.buttons}>
              <Button mode="contained-tonal" icon="video-outline" testID="camera-watch-live"
                onPress={() => navigation.navigate('CameraView', { deviceId: c.id, householdId: hh, deviceName: c.name })}>
                Watch it live
              </Button>
              {isAdmin && (
                <Button mode="outlined" icon="bell-outline" testID="camera-tell-me" onPress={() => setWatching(c)}>What to watch for</Button>
              )}
            </View>
            <SayIt lead="To hear about something, just say it:" example={`Tell me when someone comes to the ${c.name.toLowerCase()}`} />
          </Card.Content>
        </Card>
      ))}
      {cameras && !added && (
        <Card mode="outlined" testID="camera-needs-addon">
          <Card.Content>
            <Text>
              Jarvis can’t see this {thing} yet. It needs its add-on{secret ? ', or its password is different' : ''}.
            </Text>
          </Card.Content>
          <NeedsAddons kinds={['camera']} />
        </Card>
      )}

      <Advanced summary="The camera's address" testID="camera-advanced">
        <Text variant="bodySmall" style={muted}>
          Jarvis scans with your primary node and its camera add-on, then imports the camera at this address (or every camera it
          finds, when none reports the address).
        </Text>
        {given && <Text variant="bodySmall" style={muted} selectable>{technicalLine(given)}</Text>}
        {secret && <Text variant="bodySmall" style={muted}>The password is saved as {secret.key} on that node.</Text>}
        {problem && <Text variant="bodySmall" style={muted}>Error: {problem.detail}</Text>}
      </Advanced>

      {watching && (
        <CameraWatchDialog visible householdId={hh} deviceId={watching.id} onDismiss={() => setWatching(null)} />
      )}
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  added: { gap: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default CameraAddScreen;
