import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  List,
  Portal,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import { listNodes } from '../../api/nodeApi';
import { getSmartHomeConfig, listLANDevices } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { SetupScreen } from '../../components/SetupScreen';
import { useSetupNodeDiscovery } from '../../hooks/useSetupNodeDiscovery';
import type { DevicesStackParamList } from '../../navigation/types';
import {
  ADDRESS_HINT,
  detailOf,
  isSmartHome,
  kindIcons,
  kindNames,
  parseLANAddress,
  rowKey,
  technicalLine,
} from '../../services/deviceSetup';
import type { LANDevice, LANKind } from '../../types/SmartHome';
import { nodeDisplayName } from '../../utils/nodeKind';

type Props = NativeStackScreenProps<DevicesStackParamList, 'AddDevice'>;

/** A speaker announces itself by an id, so it goes by what it is; its id is under Advanced. */
const titleOf = (d: LANDevice) => (d.kind === 'speaker' ? 'Jarvis speaker' : d.name);
const lineOf = (d: LANDevice) => (d.kind === 'speaker' ? 'Ready to set up' : kindNames[d.kind]);

/**
 * AddDeviceScreen is "Add to your home" (jarvis-server docs/SIMPLE-SETUP.md, Add 1 and N12): what
 * Jarvis found on the Wi-Fi, the five things to add, and "Add it by hand".
 */
const AddDeviceScreen = ({ navigation, route }: Props) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const hh = useAuth().state.activeHouseholdId ?? '';
  const scan = useQuery({
    queryKey: ['lanDevices', hh],
    queryFn: () => listLANDevices(hh),
    enabled: !!hh,
    retry: false,
    staleTime: Infinity,
  });
  // The phone hears speakers waiting for setup too, when jarvisd can't (it runs in a container).
  const heard = useSetupNodeDiscovery();
  const [byHand, setByHand] = useState(!!route.params?.byHand);
  useEffect(() => {
    if (route.params?.byHand) setByHand(true);
  }, [route.params]);
  const [kind, setKind] = useState<LANKind>('home_assistant');
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState('');
  const [oldPhone, setOldPhone] = useState(false);
  const [scanNote, setScanNote] = useState('');

  const found = [...(scan.data?.devices ?? [])];
  for (const n of heard.nodes) {
    const d: LANDevice = { kind: 'speaker', name: n.nodeId, address: n.address, port: n.port, service: '_jarvis-setup._tcp' };
    if (!found.some((f) => f.kind === 'speaker' && (f.address === d.address || f.name === d.name))) found.push(d);
  }
  const speakers = found.filter((d) => d.kind === 'speaker');
  const cameras = found.filter((d) => d.kind === 'camera');
  const smart = found.filter(isSmartHome);

  const setUp = (d: LANDevice, others: LANDevice[] = []) => {
    if (d.kind === 'speaker') navigation.navigate('SpeakerFound', { address: d.address, port: d.port || undefined });
    else if (d.kind === 'camera') navigation.navigate('CameraAdd', { camera: d });
    else navigation.navigate('SmartHome', { found: [d, ...others.filter((o) => rowKey(o) !== rowKey(d))] });
  };

  const addByHand = () => {
    const parsed = parseLANAddress(address);
    if (!parsed) {
      setAddressError(ADDRESS_HINT);
      return;
    }
    setAddressError('');
    setUp({ kind, name: kindNames[kind], address: parsed.host, port: parsed.port ?? 0, service: 'by hand' });
  };

  // The full scan: a node looks for every device it can control, to pick from one by one.
  const scanWithNode = async () => {
    setScanNote('');
    try {
      const nodes = await listNodes(hh);
      const primaryId = (await getSmartHomeConfig(hh).catch(() => null))?.primary_node_id;
      const primary = nodes.find((n) => n.node_id === primaryId);
      // An offline node never answers, so the scan would only time out.
      const target = primary?.online ? primary : nodes.find((n) => n.online);
      if (!target) {
        setScanNote('No node is online to scan for devices');
        return;
      }
      if (primary && primary !== target) {
        setScanNote(`${nodeDisplayName(primary)} is offline, scanning with ${nodeDisplayName(target)}`);
      }
      navigation.navigate('DeviceDiscovery', { nodeId: target.node_id });
    } catch {
      setScanNote('Failed to fetch nodes');
    }
  };

  if (!hh) return <SetupScreen title="Add to your home" intro="Join or create a home first."><View /></SetupScreen>;

  const choices: { id: string; icon: string; title: string; line: string; go: () => void }[] = [
    {
      id: 'speaker', icon: 'speaker-wireless', title: 'A Jarvis speaker', line: 'Talk to Jarvis in any room',
      go: () => (speakers.length === 1 ? setUp(speakers[0]) : navigation.navigate('AddNode')),
    },
    {
      id: 'computer', icon: 'laptop', title: 'A computer', line: 'Jarvis listens and helps on it',
      go: () => navigation.navigate('AddComputer'),
    },
    {
      id: 'smart-home', icon: 'lightbulb-outline', title: 'Lights, plugs and smart devices',
      line: 'Home Assistant, Hue, and others on your Wi-Fi', go: () => navigation.navigate('SmartHome', { found: smart }),
    },
    {
      id: 'camera', icon: 'doorbell-video', title: 'A camera or doorbell', line: "See who's at the door",
      go: () => navigation.navigate('CameraAdd', cameras.length === 1 ? { camera: cameras[0] } : undefined),
    },
    {
      id: 'old-phone', icon: 'tablet-cellphone', title: 'An old phone or tablet',
      line: 'Turn it into a Jarvis screen for the kitchen', go: () => setOldPhone(true),
    },
  ];

  return (
    <SetupScreen title="Add to your home" intro="What would you like to add?" testID="add-device">
      <Card mode="outlined">
        {choices.map((c, i) => (
          <React.Fragment key={c.id}>
            {i > 0 && <Divider />}
            <List.Item testID={`add-${c.id}`} title={c.title} description={c.line} titleNumberOfLines={2}
              left={(p) => <List.Icon {...p} icon={c.icon} color={theme.colors.primary} />}
              right={(p) => <List.Icon {...p} icon="chevron-right" />} onPress={c.go} />
          </React.Fragment>
        ))}
      </Card>

      <View style={styles.heading}>
        <Text variant="titleMedium">Found on your Wi-Fi</Text>
        <Button compact icon="refresh" testID="add-look-again" disabled={scan.isFetching} onPress={() => void scan.refetch()}>
          Look again
        </Button>
      </View>
      {found.length > 0 && (
        <Card mode="outlined" testID="add-found">
          {found.map((d, i) => (
            <React.Fragment key={rowKey(d)}>
              {i > 0 && <Divider />}
              <List.Item testID={`found-${d.kind}-${d.address}`} title={titleOf(d)} description={lineOf(d)}
                left={(p) => <List.Icon {...p} icon={kindIcons[d.kind]} />}
                right={(p) => <List.Icon {...p} icon="chevron-right" />}
                onPress={() => setUp(d, isSmartHome(d) ? smart : [])} />
            </React.Fragment>
          ))}
        </Card>
      )}
      {scan.isFetching ? (
        <View style={styles.looking} testID="add-looking">
          <ActivityIndicator size="small" />
          <Text style={muted}>Looking on your Wi-Fi…</Text>
        </View>
      ) : found.length === 0 && (
        <Text testID={scan.isError ? 'add-error' : 'add-empty'} style={muted}>
          {scan.isError
            ? "Jarvis couldn't look on your Wi-Fi. Look again, or add it by hand."
            : 'Nothing found on your Wi-Fi. Check the device is on and on the same Wi-Fi as Jarvis, then look again.'}
        </Text>
      )}

      {!byHand ? (
        <Button mode="text" testID="add-by-hand" onPress={() => setByHand(true)}>Don’t see yours? Add it by hand</Button>
      ) : (
        <Card mode="outlined" testID="add-by-hand-form">
          <Card.Content style={styles.form}>
            <Text variant="titleMedium">Add it by hand</Text>
            <View style={styles.chips}>
              {(Object.keys(kindNames) as LANKind[]).map((k) => (
                <Chip key={k} testID={`by-hand-${k}`} selected={kind === k} showSelectedCheck
                  accessibilityState={{ selected: kind === k }} onPress={() => setKind(k)}>
                  {kindNames[k]}
                </Chip>
              ))}
            </View>
            <TextInput mode="outlined" label="Address" placeholder="192.168.1.20" value={address} testID="by-hand-address"
              autoCapitalize="none" autoCorrect={false} error={!!addressError} onSubmitEditing={addByHand}
              onChangeText={(t) => { setAddress(t); setAddressError(''); }} />
            <HelperText type={addressError ? 'error' : 'info'} visible>
              {addressError || "Find it in the device's own app or your router."}
            </HelperText>
            <Button mode="contained" testID="by-hand-continue" disabled={!address.trim()} onPress={addByHand}>Continue</Button>
          </Card.Content>
        </Card>
      )}

      <Advanced summary="Addresses and a full device scan" testID="add-advanced">
        <Text variant="bodySmall" style={muted}>
          Jarvis listens for mDNS announcements on its own network for a few seconds. It doesn’t connect to anything it finds.
        </Text>
        {scan.isError && <Text variant="bodySmall" style={muted}>Error: {detailOf(scan.error)}</Text>}
        {!!scan.data?.error && (
          <Text variant="bodySmall" style={muted}>
            Jarvis couldn’t listen: {scan.data.error}. If Jarvis runs in Docker, it needs host networking to see devices.
          </Text>
        )}
        {found.map((d) => (
          <Text key={rowKey(d)} variant="bodySmall" style={muted} selectable>{technicalLine(d)}</Text>
        ))}
        <Button mode="outlined" icon="radar" testID="add-scan-node" onPress={() => void scanWithNode()}>Scan with a node</Button>
        {!!scanNote && <Text variant="bodySmall" testID="add-scan-note">{scanNote}</Text>}
      </Advanced>

      <Portal>
        <Dialog visible={oldPhone} onDismiss={() => setOldPhone(false)} testID="old-phone-dialog">
          <Dialog.Title>Use an old phone or tablet</Dialog.Title>
          <Dialog.Content>
            <Text>
              Install the Jarvis app on it, sign in, and leave it open on Home. Plug it in, and set its screen to stay on.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setOldPhone(false)}>Got it</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  looking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  form: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default AddDeviceScreen;
