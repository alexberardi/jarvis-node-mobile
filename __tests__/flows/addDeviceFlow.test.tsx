// "Add to your home" (simple setup 5a): the six real screens on a real native stack, with the real
// provisioning hook and device-setup logic; only the HTTP and native leaves are mocked.
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Button, PaperProvider, Text } from 'react-native-paper';

import { requestProvisioningToken } from '../../src/api/commandCenterApi';
import { listNodes, updateNode } from '../../src/api/nodeApi';
import * as provisioningApi from '../../src/api/provisioningApi';
import * as smartHomeApi from '../../src/api/smartHomeApi';
import AddDeviceScreen from '../../src/screens/AddDevice/AddDeviceScreen';
import CameraAddScreen from '../../src/screens/AddDevice/CameraAddScreen';
import SmartHomeRoomsScreen from '../../src/screens/AddDevice/SmartHomeRoomsScreen';
import SmartHomeScreen from '../../src/screens/AddDevice/SmartHomeScreen';
import SpeakerFoundScreen from '../../src/screens/AddDevice/SpeakerFoundScreen';
import SpeakerRoomScreen from '../../src/screens/AddDevice/SpeakerRoomScreen';
import { encryptAndPushConfig } from '../../src/services/configPushService';
import { hasK2 } from '../../src/services/k2Service';
import { fetchSettingsSnapshot } from '../../src/services/settingsSnapshotFetch';
import { lightTheme } from '../../src/theme';

jest.mock('../../src/api/smartHomeApi', () => ({
  listLANDevices: jest.fn(),
  getSmartHomeConfig: jest.fn(),
  updateSmartHomeConfig: jest.fn(),
  requestDeviceScan: jest.fn(),
  pollDeviceScan: jest.fn(),
  listRooms: jest.fn(),
  createRoom: jest.fn(),
  importDevices: jest.fn(),
  listDevices: jest.fn(),
  updateDevice: jest.fn(),
}));
jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn(), updateNode: jest.fn() }));
jest.mock('../../src/api/commandCenterApi', () => ({ requestProvisioningToken: jest.fn() }));
jest.mock('../../src/api/provisioningApi', () => ({
  getNodeInfo: jest.fn(),
  scanNetworks: jest.fn(),
  provision: jest.fn(),
  provisionK2: jest.fn(),
  getNodeRegistrationStatus: jest.fn(),
  setNodeIp: jest.fn(),
}));
jest.mock('../../src/services/k2Service', () => ({
  hasK2: jest.fn(),
  generateK2: jest.fn(async (nodeId: string) => ({ nodeId, kid: 'kid', k2: 'key', createdAt: 'now' })),
  storeK2: jest.fn(),
}));
jest.mock('../../src/services/settingsSnapshotFetch', () => ({ fetchSettingsSnapshot: jest.fn() }));
jest.mock('../../src/services/configPushService', () => ({ encryptAndPushConfig: jest.fn() }));
jest.mock('../../src/components/CameraWatchDialog', () => {
  const { Text: T } = jest.requireActual('react-native-paper');
  return ({ deviceId }: { deviceId: string }) => <T>watch dialog {deviceId}</T>;
});
jest.mock('../../src/config/serviceConfig', () => ({
  getCommandCenterUrl: () => 'http://192.168.1.5:7703',
  getServiceConfig: () => ({ configServiceUrl: 'http://192.168.1.5:7700' }),
}));
let mockHeard: { nodeId: string; address: string; port: number }[] = [];
jest.mock('../../src/hooks/useSetupNodeDiscovery', () => ({ useSetupNodeDiscovery: () => ({ nodes: mockHeard, status: 'empty' }) }));
let mockRole = 'admin';
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok', households: [{ id: 'hh', role: mockRole }], user: { id: 1 } } }),
}));

const api = smartHomeApi as jest.Mocked<typeof smartHomeApi>;
const prov = provisioningApi as jest.Mocked<typeof provisioningApi>;

const HOME = { kind: 'home_assistant', name: 'Home', address: '192.168.1.10', port: 8123, service: '_home-assistant._tcp' };
const HUE = { kind: 'hue', name: 'Philips Hue', address: '192.168.1.20', port: 443, service: '_hue._tcp' };
const BELL = { kind: 'camera', name: 'Reolink video doorbell', address: '192.168.1.40', port: 554, service: '_rtsp._tcp' };
const SPEAKER = { kind: 'speaker', name: 'node-abc', address: '192.168.1.60', port: 8080, service: '_jarvis-setup._tcp' };

const node = (over = {}) => ({ node_id: 'n1', room: 'Kitchen', online: true, last_seen: null, ...over });
const scanned = (entity_id: string, name: string, over = {}) => ({
  entity_id, name, domain: entity_id.split('.')[0], already_registered: false, existing_device_id: null, ...over,
});
const inJarvis = (entity_id: string, name: string, room_id: string | null) =>
  ({ id: `id-${entity_id}`, entity_id, name, domain: entity_id.split('.')[0], room_id }) as any;
const signIn = (set: boolean) => ({
  commands: [{
    command_name: 'control_device', associated_service: 'Home Assistant',
    secrets: [{ key: 'HOME_ASSISTANT_API_KEY', scope: 'integration', required: true, is_sensitive: true, is_set: set }],
    authentication: { type: 'oauth', provider: 'home_assistant', keys: ['access_token'], discovery_port: 8123 },
  }],
});

const Stack = createNativeStackNavigator<any>();
const stub = (name: string) => ({ route, navigation }: any) => (
  <>
    <Text testID={`at-${name}`}>{JSON.stringify(route.params ?? null)}</Text>
    <Button testID={`leave-${name}`} onPress={() => navigation.goBack()}>back</Button>
  </>
);
const stubs = ['DevicesList', 'AddNode', 'AddComputer', 'IntegrationAuth', 'DeviceDiscovery', 'CameraView', 'StoreTab', 'SmartHomeSetup'];
const stubScreens = stubs.map((s) => [s, stub(s)] as const);

let client: QueryClient;
const open = (name = 'AddDevice', params?: object) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperProvider theme={lightTheme}>
        <NavigationContainer
          initialState={{ index: 1, routes: [{ name: 'DevicesList' }, { name, params }] }}
        >
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            {stubScreens.map(([s, c]) => <Stack.Screen key={s} name={s} component={c} />)}
            <Stack.Screen name="AddDevice" component={AddDeviceScreen as any} />
            <Stack.Screen name="SpeakerFound" component={SpeakerFoundScreen as any} />
            <Stack.Screen name="SpeakerRoom" component={SpeakerRoomScreen as any} />
            <Stack.Screen name="SmartHome" component={SmartHomeScreen as any} />
            <Stack.Screen name="SmartHomeRooms" component={SmartHomeRoomsScreen as any} />
            <Stack.Screen name="CameraAdd" component={CameraAddScreen as any} />
          </Stack.Navigator>
        </NavigationContainer>
      </PaperProvider>
    </QueryClientProvider>,
  );
};
const press = async (id: string) => {
  const el = await screen.findByTestId(id);
  await act(async () => { fireEvent.press(el); });
};
const ready = async (id: string) => waitFor(() => expect(screen.getByTestId(id)).toBeEnabled());
const paramsAt = async (name: string) => JSON.parse((await screen.findByTestId(`at-${name}`)).props.children);

beforeEach(() => {
  jest.clearAllMocks();
  mockHeard = [];
  mockRole = 'admin';
  api.listLANDevices.mockResolvedValue({ devices: [] });
  api.getSmartHomeConfig.mockResolvedValue({
    device_manager: 'jarvis_direct', primary_node_id: 'n1', use_external_devices: false, nodes: [node()],
  });
  api.updateSmartHomeConfig.mockResolvedValue({ device_manager: 'home_assistant', primary_node_id: 'n1', use_external_devices: false });
  api.requestDeviceScan.mockResolvedValue({ id: 'scan', status: 'pending' });
  api.pollDeviceScan.mockResolvedValue({ status: 'completed', request_id: 'scan', devices: [] });
  api.listRooms.mockResolvedValue([{ id: 'r-k', name: 'Kitchen' }] as any);
  api.createRoom.mockImplementation(async (_hh, r) => ({ id: `r-${r.name}`, name: r.name }) as any);
  api.importDevices.mockResolvedValue({ created: 1, updated: 0 });
  api.listDevices.mockResolvedValue([]);
  (listNodes as jest.Mock).mockResolvedValue([node()]);
  (hasK2 as jest.Mock).mockResolvedValue(false);
});
afterEach(() => client?.clear());

describe('AddDevice', () => {
  it('lists what Jarvis found in plain words, with addresses only under Advanced', async () => {
    api.listLANDevices.mockResolvedValue({ devices: [HOME, SPEAKER] as any });
    open();
    expect(await screen.findByText('Home')).toBeTruthy();
    expect(screen.getByText('Ready to set up')).toBeTruthy();
    expect(screen.queryByText(/192\.168|node-abc|mDNS/)).toBeNull();
    await press('add-advanced');
    expect(screen.getByText('Home: 192.168.1.10:8123 (_home-assistant._tcp)')).toBeTruthy();
    expect(screen.getByText('node-abc: 192.168.1.60:8080 (_jarvis-setup._tcp)')).toBeTruthy();
  });

  it('says when nothing was found, and looks again', async () => {
    open();
    expect(await screen.findByTestId('add-empty')).toBeTruthy();
    api.listLANDevices.mockResolvedValue({ devices: [HUE] as any });
    await press('add-look-again');
    expect(await screen.findByText('Philips Hue')).toBeTruthy();
  });

  it('says a failed look plainly and keeps the error for Advanced', async () => {
    api.listLANDevices.mockRejectedValue(new Error('Request failed with status code 502'));
    open();
    expect(await screen.findByTestId('add-error')).toHaveTextContent(/couldn't look on your Wi-Fi/);
    expect(screen.queryByText(/502/)).toBeNull();
    await press('add-advanced');
    expect(screen.getByText(/502/)).toBeTruthy();
  });

  it('adds the speakers the phone hears itself, once each', async () => {
    api.listLANDevices.mockResolvedValue({ devices: [SPEAKER] as any });
    mockHeard = [{ nodeId: 'node-abc', address: '192.168.1.60', port: 8080 }, { nodeId: 'node-xyz', address: '192.168.1.61', port: 8080 }];
    open();
    await screen.findByTestId('found-speaker-192.168.1.60');
    expect(screen.getAllByText('Jarvis speaker')).toHaveLength(2);
  });

  it.each([
    ['home_assistant', '192.168.1.10', 'smart-home'],
    ['hue', '192.168.1.20', 'smart-home'],
    ['tv', '192.168.1.30:8009', 'smart-home'],
    ['camera', 'doorbell.local', 'camera-add'],
    ['speaker', '192.168.1.60', 'speaker-found'],
  ])('takes a %s added by hand to its screen', async (kind, address, at) => {
    prov.getNodeInfo.mockReturnValue(new Promise(() => {}));
    (requestProvisioningToken as jest.Mock).mockReturnValue(new Promise(() => {}));
    open();
    await press('add-by-hand');
    await press(`by-hand-${kind}`);
    fireEvent.changeText(screen.getByTestId('by-hand-address'), address);
    await press('by-hand-continue');
    expect(await screen.findByTestId(at)).toBeTruthy();
  });

  it.each(['8.8.8.8', 'http://192.168.1.10', 'example.com', '192.168.1.999'])('refuses %s, which is not in the home', async (address) => {
    open();
    await press('add-by-hand');
    fireEvent.changeText(screen.getByTestId('by-hand-address'), address);
    await press('by-hand-continue');
    expect(screen.getByText(/Type an address in your home/)).toBeTruthy();
    expect(screen.queryByTestId('smart-home')).toBeNull();
  });

  it('sends a computer to pairing, and a speaker that was not found to the hotspot steps', async () => {
    open();
    await press('add-computer');
    expect(await screen.findByTestId('at-AddComputer')).toBeTruthy();
    await press('leave-AddComputer');
    await press('add-speaker');
    expect(await screen.findByTestId('at-AddNode')).toBeTruthy();
  });

  it('says how to use an old phone or tablet', async () => {
    open();
    await press('add-old-phone');
    expect(await screen.findByText(/Install the Jarvis app on it/)).toBeTruthy();
  });

  describe('Scan with a node', () => {
    const scanWith = async (nodes: object[]) => {
      api.getSmartHomeConfig.mockResolvedValue({ primary_node_id: 'zero' } as any);
      (listNodes as jest.Mock).mockResolvedValue(nodes);
      open();
      await press('add-advanced');
      await press('add-scan-node');
    };
    it('scans with the primary node when it is online', async () => {
      await scanWith([node({ node_id: 'pi4', room: 'Office' }), node({ node_id: 'zero' })]);
      expect(await paramsAt('DeviceDiscovery')).toEqual({ nodeId: 'zero' });
    });
    it('skips an offline primary node and says which node scans', async () => {
      await scanWith([node({ node_id: 'zero', online: false }), node({ node_id: 'pi4', room: 'Office' })]);
      expect(await paramsAt('DeviceDiscovery')).toEqual({ nodeId: 'pi4' });
      await press('leave-DeviceDiscovery');
      expect(await screen.findByText('Kitchen is offline, scanning with Office')).toBeTruthy();
    });
    it('says so and does not open the scan when no node is online', async () => {
      await scanWith([node({ node_id: 'zero', online: false })]);
      expect(await screen.findByText('No node is online to scan for devices')).toBeTruthy();
      expect(screen.queryByTestId('at-DeviceDiscovery')).toBeNull();
    });
  });
});

describe('SpeakerFound and SpeakerRoom', () => {
  beforeEach(() => {
    (requestProvisioningToken as jest.Mock).mockResolvedValue({ token: 'tok', node_id: 'new-node', expires_in: 1800, expires_at: '' });
    prov.getNodeInfo.mockResolvedValue({ node_id: 'node-abc', hardware: 'pi-zero-2w', firmware_version: '1.2', mac_address: '', capabilities: [], state: 'AP_MODE' });
    prov.scanNetworks.mockResolvedValue([
      { ssid: 'Guest', signal_strength: -70, security: 'OPEN' },
      { ssid: 'MapleHome', signal_strength: -60, security: 'WPA2' },
      { ssid: 'MapleHome', signal_strength: -40, security: 'WPA2' },
    ]);
    prov.provisionK2.mockResolvedValue({ success: true });
    prov.provision.mockResolvedValue({ success: true, node_id: 'new-node', room_name: '' });
    prov.getNodeRegistrationStatus.mockRejectedValue(new Error('gone'));
    api.getSmartHomeConfig.mockResolvedValue({ nodes: [node({ node_id: 'new-node' })] } as any);
  });

  it('puts the speaker on the strongest Wi-Fi, then gives it a room and a name', async () => {
    api.listLANDevices.mockResolvedValue({ devices: [SPEAKER] as any });
    open();
    await press('found-speaker-192.168.1.60');
    expect(await screen.findByTestId('speaker-wifi-MapleHome')).toBeTruthy();
    expect(prov.setNodeIp).toHaveBeenCalledWith('192.168.1.60', 8080);
    expect(screen.queryByText(/192\.168|node-abc|pi-zero/)).toBeNull();
    expect(screen.getByTestId('speaker-connect')).toBeDisabled(); // no password yet
    fireEvent.changeText(screen.getByTestId('speaker-password'), 'maple-pass');
    await press('speaker-connect');

    expect(await screen.findByTestId('speaker-room')).toBeTruthy();
    expect(prov.provision).toHaveBeenCalledWith(expect.objectContaining({
      ssid: 'MapleHome', password: 'maple-pass', household_id: 'hh', node_id: 'new-node', command_center_url: 'http://192.168.1.5:7703',
    }));
    expect(screen.getByTestId('speaker-room-done')).toBeDisabled();
    await press('speaker-room-Kitchen');
    await press('speaker-room-done');
    expect(await screen.findByTestId('at-DevicesList')).toBeTruthy();
    expect(updateNode).toHaveBeenCalledWith('new-node', { room: 'Kitchen', name: 'Kitchen speaker' });
    expect(api.createRoom).not.toHaveBeenCalled();
  });

  it('asks no password for an open network', async () => {
    open('SpeakerFound', { address: '192.168.1.60' });
    await press('speaker-wifi-Guest');
    expect(screen.queryByTestId('speaker-password')).toBeNull();
    await press('speaker-connect');
    await screen.findByTestId('speaker-room');
    expect(prov.provision).toHaveBeenCalledWith(expect.objectContaining({ ssid: 'Guest', password: '' }));
  });

  it('says plainly when the speaker cannot be reached, and tries again', async () => {
    (requestProvisioningToken as jest.Mock).mockRejectedValueOnce(new Error('timeout of 10000ms exceeded'));
    open('SpeakerFound', { address: '192.168.1.60' });
    expect(await screen.findByText(/Couldn't reach the speaker/)).toBeTruthy();
    expect(screen.queryByText(/10000ms/)).toBeNull();
    await press('speaker-unreachable-fix');
    expect(await screen.findByTestId('speaker-wifi-MapleHome')).toBeTruthy();
  });

  it('says to check the password when the speaker reports it could not join, and keeps the reason in Advanced', async () => {
    api.getSmartHomeConfig.mockResolvedValue({ nodes: [] } as any);
    prov.getNodeRegistrationStatus.mockResolvedValue({ nodeState: 'ERROR', message: '', registrationFailed: true, failureReason: 'wifi_connect_failed' });
    open('SpeakerFound', { address: '192.168.1.60' });
    await screen.findByTestId('speaker-wifi-MapleHome');
    fireEvent.changeText(screen.getByTestId('speaker-password'), 'wrong');
    await press('speaker-connect');
    expect(await screen.findByText(/Check the password for MapleHome/)).toBeTruthy();
    expect(screen.queryByText(/wifi_connect_failed/)).toBeNull();
    await ready('speaker-connect'); // can be sent again with another password
    await press('speaker-advanced');
    expect(screen.getByText(/wifi_connect_failed/)).toBeTruthy();
  });

  it('makes a new room, and keeps the choice when saving fails', async () => {
    (updateNode as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    open('SpeakerRoom', { nodeId: 'new-node' });
    await press('speaker-room-new');
    fireEvent.changeText(screen.getByTestId('speaker-room-new-name'), 'Sun room');
    await press('speaker-room-add');
    await press('speaker-room-done');
    expect(await screen.findByText("Couldn't save the room.")).toBeTruthy();
    expect(api.createRoom).toHaveBeenCalledWith('hh', { name: 'Sun room' });
    api.listRooms.mockResolvedValue([{ id: 'r-k', name: 'Kitchen' }, { id: 'r-s', name: 'Sun room' }] as any);
    await press('speaker-room-failed-fix');
    expect(await screen.findByTestId('at-DevicesList')).toBeTruthy();
    expect(updateNode).toHaveBeenLastCalledWith('new-node', { room: 'Sun room', name: 'Sun room speaker' });
  });
});

describe('SmartHome and SmartHomeRooms', () => {
  const lights = [
    scanned('light.ceiling', 'Ceiling light', { area: 'Kitchen' }),
    scanned('light.lamp', 'Floor lamp', { area: 'Den' }),
    scanned('fan.desk', 'Desk fan'),
    scanned('camera.front', 'Front camera'),
  ];
  const go = async (found: object[]) => {
    open('SmartHome', { found });
    await ready('smart-home-continue');
    await press('smart-home-continue');
  };

  it('makes Home Assistant what controls the home, brings the devices in by room, and moves one', async () => {
    api.pollDeviceScan.mockResolvedValue({ status: 'completed', request_id: 'scan', devices: lights as any });
    const sorted = [inJarvis('light.ceiling', 'Ceiling light', 'r-k'), inJarvis('fan.desk', 'Desk fan', null), inJarvis('light.old', 'Old light', 'r-k')];
    api.listDevices.mockResolvedValue(sorted);
    await go([HOME, HUE]);
    expect(await screen.findByTestId('smart-home-rooms')).toBeTruthy();
    expect(api.updateSmartHomeConfig).toHaveBeenCalledWith('hh', { device_manager: 'home_assistant' });
    expect(api.createRoom.mock.calls).toEqual([['hh', { name: 'Den' }]]); // Kitchen is there already
    const [, sent, by] = api.importDevices.mock.calls[0];
    expect(by).toBe('n1');
    expect(sent.map((d) => [d.entity_id, d.room_id])).toEqual([['light.ceiling', 'r-k'], ['light.lamp', 'r-Den'], ['fan.desk', undefined]]);

    expect(await screen.findByText('1 without a room')).toBeTruthy();
    expect(screen.getByText('“Turn off the kitchen lights”')).toBeTruthy();
    expect(screen.queryByText('Old light')).toBeNull(); // only what was just brought in
    await press('move-fan.desk');
    await press('move-to-Kitchen');
    api.listDevices.mockResolvedValue([sorted[0], { ...sorted[1], room_id: 'r-k' }]);
    await press('move-save');
    expect(api.updateDevice).toHaveBeenCalledWith('hh', 'id-fan.desk', { room_id: 'r-k' });
    await waitFor(() => expect(screen.queryByText('1 without a room')).toBeNull());
    await press('rooms-looks-good');
    expect(await screen.findByTestId('at-DevicesList')).toBeTruthy();
  });

  it("opens the add-on's own sign-in at the address found, then carries on by itself", async () => {
    (hasK2 as jest.Mock).mockResolvedValue(true);
    (fetchSettingsSnapshot as jest.Mock).mockResolvedValue(signIn(false));
    api.pollDeviceScan.mockResolvedValue({ status: 'completed', request_id: 'scan', devices: lights as any });
    await go([HOME]);
    const params = await paramsAt('IntegrationAuth');
    expect(params).toMatchObject({ nodeId: 'n1', providerBaseUrl: 'http://192.168.1.10:8123' });
    expect(JSON.parse(params.authConfig).provider).toBe('home_assistant');
    expect(api.requestDeviceScan).not.toHaveBeenCalled();
    expect(api.updateSmartHomeConfig).not.toHaveBeenCalled();
    (fetchSettingsSnapshot as jest.Mock).mockResolvedValue(signIn(true));
    await press('leave-IntegrationAuth');
    expect(await screen.findByTestId('smart-home-rooms')).toBeTruthy();
  });

  it('says so when the sign-in was left undone, without opening it again', async () => {
    jest.useFakeTimers();
    try {
      (hasK2 as jest.Mock).mockResolvedValue(true);
      (fetchSettingsSnapshot as jest.Mock).mockResolvedValue(signIn(false));
      await go([HOME]);
      await press('leave-IntegrationAuth');
      await act(async () => { await jest.advanceTimersByTimeAsync(10000); });
      expect(screen.getByText(/Home Assistant isn't signed in yet/)).toBeTruthy();
      expect(screen.queryByTestId('at-IntegrationAuth')).toBeNull();
      expect(api.requestDeviceScan).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells a member that only an admin can hand the home to Home Assistant', async () => {
    api.updateSmartHomeConfig.mockRejectedValue({ response: { status: 403, data: { detail: 'Household admin required' } } });
    await go([HOME]);
    expect(await screen.findByText(/Only a household admin/)).toBeTruthy();
    expect(api.requestDeviceScan).not.toHaveBeenCalled();
  });

  it('leaves the device manager alone for an unticked Home Assistant', async () => {
    open('SmartHome', { found: [HOME, HUE] });
    await ready('smart-home-continue');
    await press('smart-home-home_assistant');
    await press('smart-home-continue');
    expect(await screen.findByTestId('needs-addon-hue')).toBeTruthy();
    expect(screen.queryByTestId('needs-addon-home_assistant')).toBeNull();
    expect(api.updateSmartHomeConfig).not.toHaveBeenCalled();
    await press('find-addon-hue');
    expect(await paramsAt('StoreTab')).toEqual({ screen: 'StoreBrowse', params: { q: 'Hue' } });
  });

  it('says a failed scan plainly, with the detail and the token way under Advanced', async () => {
    api.pollDeviceScan.mockResolvedValue({ status: 'failed', request_id: 'scan', error_message: 'KeyError: x' });
    await go([HOME]);
    expect(await screen.findByText(/couldn't bring them in/)).toBeTruthy();
    expect(screen.queryByText(/KeyError|token/)).toBeNull();
    await press('smart-home-advanced');
    expect(screen.getByText(/KeyError/)).toBeTruthy();
    await press('smart-home-token');
    expect(await paramsAt('SmartHomeSetup')).toEqual({ screen: 'HAAuth', params: { haUrl: 'http://192.168.1.10:8123' } });
  });

  it('goes back to add one by hand when nothing was found', async () => {
    open();
    await press('add-smart-home');
    await press('smart-home-by-hand');
    expect(await screen.findByTestId('by-hand-address')).toBeTruthy();
  });
});

describe('CameraAdd', () => {
  const front = scanned('camera.front', 'Front door', { local_ip: '192.168.1.40' });
  const back = scanned('camera.back', 'Back yard', { local_ip: '192.168.1.41' });
  beforeEach(() => {
    api.pollDeviceScan.mockResolvedValue({ status: 'completed', request_id: 'scan', devices: [front, back, scanned('light.x', 'Lamp')] as any });
    api.listDevices.mockResolvedValue([inJarvis('camera.front', 'Front door', null), inJarvis('camera.back', 'Back yard', null)]);
  });

  it("saves the doorbell's password to its add-on, adds only that camera, and offers what to watch for", async () => {
    (hasK2 as jest.Mock).mockResolvedValue(true);
    (fetchSettingsSnapshot as jest.Mock).mockResolvedValue({
      commands: [],
      device_families: [{
        family_name: 'reolink', friendly_name: 'Reolink',
        secrets: [{ key: 'REOLINK_PASSWORD', scope: 'integration', required: true, is_sensitive: true, is_set: false }],
      }],
    });
    open('CameraAdd', { camera: BELL });
    expect(screen.getByText('Found a doorbell')).toBeTruthy();
    fireEvent.changeText(await screen.findByTestId('camera-password'), 'bell-pass');
    expect(screen.getByText('The one you made in the Reolink app.')).toBeTruthy();
    await press('camera-add-button');
    expect(await screen.findByText('Front door is in Jarvis')).toBeTruthy();
    expect(screen.queryByText('Back yard is in Jarvis')).toBeNull();
    expect(encryptAndPushConfig).toHaveBeenCalledWith('n1', 'settings:secrets', { REOLINK_PASSWORD: 'bell-pass' });
    expect(api.importDevices.mock.calls[0][1].map((d) => d.entity_id)).toEqual(['camera.front']);
    await press('camera-tell-me');
    expect(screen.getByText('watch dialog id-camera.front')).toBeTruthy();
    await press('camera-watch-live');
    expect(await paramsAt('CameraView')).toEqual({ deviceId: 'id-camera.front', householdId: 'hh', deviceName: 'Front door' });
  });

  it('takes a typed address, and leaves what to watch for to admins', async () => {
    mockRole = 'member';
    open('CameraAdd');
    fireEvent.changeText(screen.getByTestId('camera-address'), 'example.com');
    await ready('camera-add-button');
    await press('camera-add-button');
    expect(screen.getByText(/Type an address in your home/)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('camera-address'), '192.168.1.41');
    await press('camera-add-button');
    expect(await screen.findByText('Back yard is in Jarvis')).toBeTruthy();
    expect(screen.queryByTestId('camera-tell-me')).toBeNull();
    await press('camera-done');
    expect(await screen.findByTestId('at-DevicesList')).toBeTruthy();
  });

  it('points at the add-on when no camera turns up', async () => {
    api.pollDeviceScan.mockResolvedValue({ status: 'completed', request_id: 'scan', devices: [] });
    open('CameraAdd', { camera: BELL });
    await ready('camera-add-button');
    await press('camera-add-button');
    expect(await screen.findByTestId('camera-needs-addon')).toBeTruthy();
    await press('find-addon-camera');
    expect(await paramsAt('StoreTab')).toEqual({ screen: 'StoreBrowse', params: { q: 'Camera' } });
  });

  it('says when no speaker is online to look', async () => {
    api.getSmartHomeConfig.mockResolvedValue({ primary_node_id: 'n1', nodes: [node({ online: false })] } as any);
    open('CameraAdd', { camera: BELL });
    await ready('camera-add-button');
    await press('camera-add-button');
    expect(await screen.findByText(/No Jarvis speaker is online/)).toBeTruthy();
  });
});
