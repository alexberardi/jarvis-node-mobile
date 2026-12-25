import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Checkbox, Divider, Text, useTheme } from 'react-native-paper';

import { getSmartHomeConfig, updateSmartHomeConfig } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { NeedsAddons, Problem, SetupScreen } from '../../components/SetupScreen';
import type { DevicesStackParamList } from '../../navigation/types';
import {
  Cancelled,
  defaultNode,
  detailOf,
  homeAssistantSignIn,
  kindNames,
  readNodeCredentials,
  rowKey,
  scanAndImport,
  type ScanImport,
  statusOf,
  technicalLine,
} from '../../services/deviceSetup';
import type { LANDevice, LANKind } from '../../types/SmartHome';

type Props = NativeStackScreenProps<DevicesStackParamList, 'SmartHome'>;

const what: Partial<Record<LANKind, string>> = {
  home_assistant: 'Its lights, plugs and sensors',
  hue: 'Press the button on the Hue bridge when asked',
  tv: 'Turn it on, off and change the volume',
};
const HA_PORT = 8123;
const haUrl = (d: LANDevice) => `http://${d.address}:${d.port || HA_PORT}`;
/** The node stores a new sign-in a moment after the browser closes. */
const SIGN_IN_TRIES = 3;
export const SIGN_IN_WAIT_MS = 3000;

/** A problem already in plain words, with the button that fixes it. */
class Say extends Error {}

/**
 * SmartHomeScreen is "Found on your Wi-Fi" for Home Assistant, Hue and TVs (simple setup 5a).
 * Continue signs in to Home Assistant through its add-on's own sign-in, makes it what controls the
 * home, then brings the devices in, sorted into rooms.
 */
const SmartHomeScreen = ({ navigation, route }: Props) => {
  const { found } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const qc = useQueryClient();
  const auth = useAuth().state;
  const hh = auth.activeHouseholdId ?? '';
  const config = useQuery({ queryKey: ['smartHomeConfig', hh], queryFn: () => getSmartHomeConfig(hh), enabled: !!hh });
  const [ticked, setTicked] = useState(() => new Set(found.map(rowKey)));
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState<{ say: string; detail: string }>();
  const [result, setResult] = useState<ScanImport>();
  const request = useRef<AbortController | null>(null);
  const signingIn = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  const chosen = found.filter((d) => ticked.has(rowKey(d)));
  const ha = chosen.find((d) => d.kind === 'home_assistant');

  /** True when Home Assistant is ready; false when its sign-in was opened. */
  const signedIn = async (nodeId: string, url: string, back: boolean, signal: AbortSignal): Promise<boolean> => {
    let need = homeAssistantSignIn(await readNodeCredentials(hh, nodeId));
    for (let i = 1; back && need && i < SIGN_IN_TRIES && !signal.aborted; i++) {
      await new Promise((r) => setTimeout(r, SIGN_IN_WAIT_MS));
      need = homeAssistantSignIn(await readNodeCredentials(hh, nodeId));
    }
    if (signal.aborted) throw new Cancelled('Cancelled');
    if (!need) return true;
    if (back) throw new Say("Home Assistant isn't signed in yet. Sign in to it, then Jarvis brings your devices in.");
    signingIn.current = true;
    navigation.navigate('IntegrationAuth', {
      authConfig: JSON.stringify(need.auth),
      nodeId,
      accessToken: auth.accessToken ?? '',
      providerBaseUrl: url,
    });
    return false;
  };

  const bringIn = async (back = false) => {
    if (!config.data) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setProblem(undefined);
    setResult(undefined);
    try {
      const node = defaultNode(config.data);
      if (!node) throw new Say('No Jarvis speaker is online to look for devices. Turn one on, then try again.');
      if (ha) {
        setBusy('Checking Home Assistant…');
        if (!(await signedIn(node.node_id, haUrl(ha), back, signal))) return;
        if (config.data.device_manager !== 'home_assistant') {
          try {
            await updateSmartHomeConfig(hh, { device_manager: 'home_assistant' });
          } catch (err) {
            if (statusOf(err) !== 403) throw err;
            throw new Say('Only a household admin can let Home Assistant control your home. Ask yours, or untick it.');
          }
          void qc.invalidateQueries({ queryKey: ['smartHomeConfig', hh] });
        }
      }
      setBusy('Bringing them in. This can take up to two minutes…');
      // Cameras have their own screen.
      const r = await scanAndImport(hh, config.data, signal, (d) => d.domain !== 'camera');
      void qc.invalidateQueries({ queryKey: ['devices', hh] });
      void qc.invalidateQueries({ queryKey: ['rooms', hh] });
      if (signal.aborted) return;
      if (r.imported.length > 0) {
        navigation.navigate('SmartHomeRooms', { entityIds: r.imported.map((d) => d.entity_id), fromHA: !!ha });
      } else setResult(r);
    } catch (err) {
      if (signal.aborted) return;
      setProblem({
        say: err instanceof Say ? err.message : "Jarvis couldn't bring them in. Check they're on, then try again.",
        detail: detailOf(err),
      });
    } finally {
      if (!signal.aborted) setBusy('');
    }
  };

  // Back from the sign-in: carry on by itself.
  const resume = useRef(bringIn);
  resume.current = bringIn;
  useFocusEffect(useCallback(() => {
    if (!signingIn.current) return;
    signingIn.current = false;
    void resume.current(true);
  }, []));

  const addByHand = () => navigation.popTo('AddDevice', { byHand: true });
  const registered = result?.found.filter((d) => d.already_registered && d.domain !== 'camera') ?? [];

  return (
    <SetupScreen
      title={found.length > 0 ? 'Found on your Wi-Fi' : 'Lights, plugs and smart devices'}
      intro={found.length > 0
        ? "Pick what Jarvis should control. You'll approve each one in its own app."
        : "Jarvis hasn't found any on your Wi-Fi. Check they're on, or add yours by hand."}
      testID="smart-home"
      footer={found.length > 0 && (
        <Button mode="contained" testID="smart-home-continue" loading={!!busy} disabled={chosen.length === 0 || !config.data || !!busy}
          onPress={() => void bringIn()}>
          Continue
        </Button>
      )}
    >
      {found.length > 0 && (
        <Card mode="outlined">
          {found.map((d, i) => (
            <React.Fragment key={rowKey(d)}>
              {i > 0 && <Divider />}
              <Checkbox.Item label={d.name} testID={`smart-home-${d.kind}`} position="leading" labelStyle={styles.label} disabled={!!busy}
                status={ticked.has(rowKey(d)) ? 'checked' : 'unchecked'}
                onPress={() => setTicked((old) => {
                  const s = new Set(old);
                  if (!s.delete(rowKey(d))) s.add(rowKey(d));
                  return s;
                })} />
              <Text variant="bodySmall" style={[muted, styles.line]}>
                {d.name === kindNames[d.kind] ? '' : `${kindNames[d.kind]} · `}{what[d.kind]}
              </Text>
            </React.Fragment>
          ))}
        </Card>
      )}

      {config.isError && <Problem testID="smart-home-config-error" say="Couldn't get your home's settings." onPress={() => void config.refetch()} />}
      {!!busy && (
        <View style={styles.busy} testID="smart-home-busy">
          <ActivityIndicator size="small" />
          <Text style={[muted, styles.flex]}>{busy}</Text>
        </View>
      )}
      {problem && <Problem testID="smart-home-problem" say={problem.say} onPress={() => void bringIn()} />}
      {result && (registered.length > 0 ? (
        <Card mode="outlined" testID="smart-home-already">
          <Card.Content style={styles.already}>
            <Text>They’re already in Jarvis.</Text>
            <Button mode="contained-tonal" testID="smart-home-see-rooms"
              onPress={() => navigation.navigate('SmartHomeRooms', { entityIds: registered.map((d) => d.entity_id), fromHA: !!ha })}>
              See their rooms
            </Button>
          </Card.Content>
        </Card>
      ) : (
        <Card mode="outlined" testID="smart-home-needs-addons">
          <Card.Content><Text>Jarvis didn’t find anything to control yet. Each of these needs its add-on.</Text></Card.Content>
          <NeedsAddons kinds={[...new Set(chosen.map((d) => d.kind))] as ('home_assistant' | 'hue' | 'tv')[]} />
        </Card>
      ))}

      <Button mode="text" testID="smart-home-by-hand" disabled={!!busy} onPress={addByHand}>Don’t see yours? Add it by hand</Button>

      {found.length > 0 && (
        <Advanced summary="Addresses and another way to connect" testID="smart-home-advanced">
          <Text variant="bodySmall" style={muted}>
            Ticking Home Assistant makes it the household’s device manager. Jarvis then scans with your primary node and imports
            what is new, in the rooms the integrations name.
          </Text>
          {problem && <Text variant="bodySmall" style={muted}>Error: {problem.detail}</Text>}
          {found.map((d) => <Text key={rowKey(d)} variant="bodySmall" style={muted} selectable>{technicalLine(d)}</Text>)}
          {ha && (
            <Button mode="outlined" testID="smart-home-token" disabled={!!busy}
              onPress={() => (navigation as any).navigate('SmartHomeSetup', { screen: 'HAAuth', params: { haUrl: haUrl(ha) } })}>
              Use an access token instead
            </Button>
          )}
        </Advanced>
      )}
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  label: { textAlign: 'left' },
  line: { marginLeft: 60, marginTop: -10, marginBottom: 12, marginRight: 16 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  already: { gap: 12 },
});

export default SmartHomeScreen;
