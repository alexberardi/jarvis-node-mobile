import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Divider, List, ProgressBar, RadioButton, Text, TextInput, useTheme } from 'react-native-paper';

import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { Problem, SetupScreen } from '../../components/SetupScreen';
import { usePendingNode } from '../../contexts/PendingNodeContext';
import { ProvisioningProvider, useProvisioningContext } from '../../contexts/ProvisioningContext';
import type { DevicesStackParamList } from '../../navigation/types';
import type { Network } from '../../types/Provisioning';

type Props = NativeStackScreenProps<DevicesStackParamList, 'SpeakerFound'>;

const SETUP_PORT = 8080;

/** One row per network name, strongest first (a scan lists each access point). */
const byStrength = (networks: Network[]): Network[] => {
  const best = new Map<string, Network>();
  for (const n of networks) {
    if (n.ssid && (best.get(n.ssid)?.signal_strength ?? -Infinity) < n.signal_strength) best.set(n.ssid, n);
  }
  return [...best.values()].sort((a, b) => b.signal_strength - a.signal_strength);
};

/**
 * SpeakerFoundScreen is "Found a Jarvis speaker" (jarvis-server docs/SIMPLE-SETUP.md, Speaker 1 of
 * 2): the Wi-Fi it should use. The speaker is already on the home's network, so the phone sets it
 * up directly (useProvisioning, the same calls as the hotspot flow) with no Wi-Fi to switch.
 */
const SpeakerFoundScreen = (props: Props) => (
  <ProvisioningProvider>
    <SpeakerFound {...props} />
  </ProvisioningProvider>
);

const SpeakerFound = ({ navigation, route }: Props) => {
  const { address, port = SETUP_PORT } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const hh = useAuth().state.activeHouseholdId ?? '';
  const { markPending } = usePendingNode();
  const p = useProvisioningContext();
  const { connect, fetchNetworks, fetchProvisioningToken, selectNetwork, confirmWifiSwitched } = p;
  const [reached, setReached] = useState<'looking' | 'no' | 'yes'>('looking');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);

  // The setup code first: it also tells which addresses to give the speaker.
  const reach = useCallback(async () => {
    setReached('looking');
    const ok = (await fetchProvisioningToken(hh)) && (await connect(address, port)) && (await fetchNetworks());
    setReached(ok ? 'yes' : 'no');
  }, [address, port, hh, fetchProvisioningToken, connect, fetchNetworks]);
  useEffect(() => { void reach(); }, [reach]);

  const networks = useMemo(() => byStrength(p.networks), [p.networks]);
  useEffect(() => {
    if (networks.length > 0 && !networks.some((n) => n.ssid === p.selectedNetwork?.ssid)) selectNetwork(networks[0]);
  }, [networks, p.selectedNetwork, selectNetwork]);

  // No hotspot to leave: once the speaker has its Wi-Fi, wait for it to join the home.
  useEffect(() => {
    if (p.state === 'awaiting_wifi_switch') confirmWifiSwitched();
  }, [p.state, confirmWifiSwitched]);

  const nodeId = p.provisioningResult?.node_id;
  useEffect(() => {
    if (p.state !== 'success' || !nodeId) return;
    markPending(nodeId, hh); // Home then waits for it to come online
    navigation.replace('SpeakerRoom', { nodeId });
  }, [p.state, nodeId, hh, markPending, navigation]);

  const ssid = p.selectedNetwork?.ssid ?? '';
  const open = p.selectedNetwork?.security?.toUpperCase() === 'OPEN';
  const busy = ['provisioning', 'awaiting_wifi_switch', 'verifying', 'success'].includes(p.state);
  const gaveUp = p.state === 'registration_failed';
  const failed = reached === 'yes' && p.state === 'error';
  const start = () => void p.startProvisioning(open ? '' : password, '', hh);

  return (
    <SetupScreen
      step="Jarvis speaker · 1 of 2"
      title="Found a Jarvis speaker"
      intro="Pick the Wi-Fi it should use."
      testID="speaker-found"
      footer={reached === 'yes' && networks.length > 0 && (
        <Button mode="contained" testID="speaker-connect" loading={busy} disabled={busy || !ssid || (!open && !password)} onPress={start}>
          {busy ? `Connecting to ${ssid}` : 'Connect speaker'}
        </Button>
      )}
    >
      <Card mode="outlined">
        <List.Item title="Jarvis speaker" description="On your Wi-Fi, waiting to be set up"
          left={(l) => <List.Icon {...l} icon="speaker-wireless" color={theme.colors.primary} />} />
      </Card>

      {reached === 'looking' && (
        <View style={styles.looking} testID="speaker-looking">
          <ActivityIndicator size="small" />
          <Text style={muted}>Asking the speaker which Wi-Fi it can see…</Text>
        </View>
      )}
      {reached === 'no' && (
        <Problem testID="speaker-unreachable" onPress={() => void reach()}
          say="Couldn't reach the speaker. Check it's plugged in and this phone is on the same Wi-Fi." />
      )}
      {reached === 'yes' && networks.length === 0 && (
        <Problem testID="speaker-no-wifi" action="Look again" onPress={() => void reach()}
          say="The speaker can't see any Wi-Fi. Move it closer to your router." />
      )}

      {reached === 'yes' && networks.length > 0 && (
        <>
          <Text variant="labelLarge">Wi-Fi</Text>
          <Card mode="outlined">
            <RadioButton.Group value={ssid} onValueChange={(v) => {
              const n = networks.find((x) => x.ssid === v);
              if (n && !busy) selectNetwork(n);
            }}>
              {networks.map((n, i) => (
                <React.Fragment key={n.ssid}>
                  {i > 0 && <Divider />}
                  <RadioButton.Item label={n.ssid} value={n.ssid} disabled={busy} testID={`speaker-wifi-${n.ssid}`} />
                </React.Fragment>
              ))}
            </RadioButton.Group>
          </Card>
          {!open && (
            <TextInput mode="outlined" label="Wi-Fi password" value={password} onChangeText={setPassword} disabled={busy}
              testID="speaker-password" secureTextEntry={!show} autoCapitalize="none" autoCorrect={false}
              right={<TextInput.Icon icon={show ? 'eye-off' : 'eye'} onPress={() => setShow(!show)}
                accessibilityLabel={show ? 'Hide password' : 'Show password'} />} />
          )}
        </>
      )}

      {busy && (
        <View testID="speaker-joining" style={styles.joining}>
          <ProgressBar progress={p.progress / 100} />
          <Text style={muted}>The speaker is joining your home. This can take a few minutes.</Text>
        </View>
      )}
      {failed && (
        <Problem testID="speaker-failed" onPress={start}
          say="The speaker couldn't be set up. Check it's still plugged in, then try again." />
      )}
      {gaveUp && (
        <>
          <Problem testID="speaker-quiet" action="Keep waiting" onPress={p.retryVerification}
            say={`The speaker hasn't joined your home. Check the password for ${ssid}, then connect it again, or give it more time.`} />
        </>
      )}

      <Advanced summary="The speaker's address and details" testID="speaker-advanced">
        <Text variant="bodySmall" style={muted} selectable>Address: {address}:{port}</Text>
        {p.nodeInfo && (
          <>
            <Text variant="bodySmall" style={muted} selectable>Speaker id: {p.nodeInfo.node_id}</Text>
            <Text variant="bodySmall" style={muted}>Hardware: {p.nodeInfo.hardware}</Text>
            <Text variant="bodySmall" style={muted}>Software: {p.nodeInfo.firmware_version}</Text>
          </>
        )}
        {!!p.error && <Text variant="bodySmall" style={muted}>Error: {p.error}</Text>}
        {!!p.failureReason && <Text variant="bodySmall" style={muted}>The speaker says: {p.failureReason}</Text>}
        <Button mode="outlined" testID="speaker-hotspot" disabled={busy} onPress={() => navigation.navigate('AddNode')}>
          Set it up over its own hotspot
        </Button>
      </Advanced>
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  looking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  joining: { gap: 8 },
});

export default SpeakerFoundScreen;
