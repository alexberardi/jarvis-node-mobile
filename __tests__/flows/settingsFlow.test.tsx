import React from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import SettingsScreen from '../../src/screens/Settings/SettingsScreen';
import { lightTheme } from '../../src/theme';
import authApi from '../../src/api/authApi';
import { getSmartHomeConfig, updateSmartHomeConfig } from '../../src/api/smartHomeApi';
import { getVoiceProfileStatus } from '../../src/api/voiceProfileApi';
import {
  arePushNotificationsEnabled,
  setPushNotificationsEnabled,
} from '../../src/services/pushNotificationService';

// L1 FLOW INTEGRATION — the Settings surface (the existing screen test is
// shallow / render-only). Asserts the real behaviors the brain hangs off of:
//   - invite-code validate-on-blur (authApi.get → /invites/:code/validate with
//     bearer header) and the Join button (authApi.post /households/join +
//     fetchHouseholds + "Joined!" Alert);
//   - create-household (authApi.post /households + "Created!" Alert), incl. the
//     error path surfacing the server detail;
//   - the destructive delete-account confirm (deleteAccount(password) from
//     useAuth, gated on password + the literal "DELETE" text) and its error
//     surface;
//   - the smart-home optimistic toggles (use-external-devices Switch +
//     primary-node radio → updateSmartHomeConfig(hh, {...}), with revert + Alert
//     on failure);
//   - load fan-out (voice-profile status, push pref, smart-home config) keyed on
//     the active household.
// Real screen + real useState; only leaf apis/services + the contexts are mocked.

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
}));
let mockRouteParams: { view?: 'you' | 'households' | 'smart_home' } | undefined;

const mockLogout = jest.fn();
const mockDeleteAccount = jest.fn();
const mockSwitchHousehold = jest.fn();
const mockFetchHouseholds = jest.fn();
let mockAuthState: any;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: mockAuthState,
    logout: mockLogout,
    deleteAccount: mockDeleteAccount,
    switchHousehold: mockSwitchHousehold,
    fetchHouseholds: mockFetchHouseholds,
  }),
}));

const mockRecheck = jest.fn();
const mockSetManualUrl = jest.fn();
jest.mock('../../src/contexts/ConfigContext', () => ({
  useConfig: () => ({
    config: {
      configServiceUrl: 'http://192.168.1.100:7700',
      authBaseUrl: 'http://192.168.1.100:7701',
      commandCenterUrl: 'http://192.168.1.100:7703',
    },
    isUsingCloud: false,
    manualUrl: null,
    recheck: mockRecheck,
    setManualUrl: mockSetManualUrl,
  }),
}));

const mockSetThemePreference = jest.fn();
jest.mock('../../src/theme/ThemeProvider', () => ({
  useThemePreference: () => ({
    isDark: false,
    toggleTheme: jest.fn(),
    paperTheme: require('../../src/theme').lightTheme,
    themePreference: 'light',
    setThemePreference: mockSetThemePreference,
  }),
}));

jest.mock('../../src/api/authApi', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({ data: { valid: false, household_name: null } }),
    post: jest.fn().mockResolvedValue({ data: {} }),
    patch: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  },
}));

jest.mock('../../src/api/smartHomeApi', () => ({
  getSmartHomeConfig: jest.fn(),
  updateSmartHomeConfig: jest.fn(),
}));

// Kinds for the Primary Node picker's icons (smart-home config carries none).
const mockListNodes = jest.fn();
jest.mock('../../src/api/nodeApi', () => ({
  listNodes: (...args: unknown[]) => mockListNodes(...args),
}));

jest.mock('../../src/api/voiceProfileApi', () => ({
  getVoiceProfileStatus: jest.fn(),
}));

jest.mock('../../src/services/pushNotificationService', () => ({
  arePushNotificationsEnabled: jest.fn(),
  setPushNotificationsEnabled: jest.fn(),
}));

jest.mock('../../src/services/clearUserData', () => ({
  clearUserData: jest.fn().mockResolvedValue(undefined),
}));

const get = authApi.get as jest.Mock;
const post = authApi.post as jest.Mock;
const getSH = getSmartHomeConfig as jest.Mock;
const updateSH = updateSmartHomeConfig as jest.Mock;
const getVP = getVoiceProfileStatus as jest.Mock;

const SMART_HOME = {
  device_manager: 'jarvis_direct',
  primary_node_id: 'node-1',
  use_external_devices: false,
  nodes: [
    { node_id: 'node-1', room: 'Kitchen', online: true, last_seen: null },
    { node_id: 'node-2', room: 'Office', online: true, last_seen: null },
  ],
};

const AUTH_HEADERS = { headers: { Authorization: 'Bearer mock-token' } };

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <PaperProvider theme={lightTheme}>{children}</PaperProvider>
    </QueryClientProvider>
  );
};

const renderScreen = () => render(<SettingsScreen />, { wrapper });

describe('Settings — flow integration (households, delete-account, smart-home toggles)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = undefined;
    mockAuthState = {
      user: { id: 1, email: 'alex@example.com', username: 'alex' },
      accessToken: 'mock-token',
      isAuthenticated: true,
      isLoading: false,
      households: [
        { id: 'hh-1', name: 'Home', role: 'admin', created_at: '2026-01-01' },
        { id: 'hh-2', name: 'Office', role: 'member', created_at: '2026-01-01' },
      ],
      activeHouseholdId: 'hh-1',
      refreshToken: null,
    };
    getSH.mockResolvedValue(SMART_HOME);
    mockListNodes.mockResolvedValue([
      { node_id: 'node-1', install_mode: 'tarball', node_kind: null },
      { node_id: 'node-2', install_mode: 'desktop-agent', node_kind: 'desktop' },
    ]);
    updateSH.mockResolvedValue(SMART_HOME);
    getVP.mockResolvedValue({ has_profile: true, sample_count: 3 });
    (arePushNotificationsEnabled as jest.Mock).mockResolvedValue(true);
    (setPushNotificationsEnabled as jest.Mock).mockResolvedValue(undefined);
  });

  it('on mount fans out the household-keyed loads (voice-profile, push pref, smart-home)', async () => {
    const utils = renderScreen();

    await waitFor(() => {
      expect(getVP).toHaveBeenCalledWith('hh-1');
      expect(getSH).toHaveBeenCalledWith('hh-1');
    });
    expect(arePushNotificationsEnabled).toHaveBeenCalled();
    // auto-play pref is read from AsyncStorage on mount
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('@jarvis/auto_play_tts');
    // voice-profile enrolled → Your voice says so
    await utils.findByText('Jarvis knows your voice');
  });

  it('invite code blur → validate via authApi.get with bearer; valid code enables Join', async () => {
    mockRouteParams = { view: 'households' };
    get.mockResolvedValueOnce({ data: { valid: true, household_name: 'Beach House' } });
    const utils = renderScreen();

    const input = utils.getByTestId('join-invite-code');
    // Join is gated until a valid code resolves
    expect(utils.getByTestId('join-household-button').props.accessibilityState?.disabled).toBe(true);

    fireEvent.changeText(input, 'ABCD1234');
    await act(async () => {
      fireEvent(input, 'blur');
    });

    expect(get).toHaveBeenCalledWith(
      '/invites/ABCD1234/validate',
      AUTH_HEADERS,
    );
    await utils.findByText("You'll join: Beach House");
    await waitFor(() =>
      expect(utils.getByTestId('join-household-button').props.accessibilityState?.disabled).toBe(false),
    );
  });

  it('invalid invite code (404) shows the error helper and keeps Join disabled', async () => {
    mockRouteParams = { view: 'households' };
    get.mockRejectedValueOnce({ response: { status: 404 } });
    const utils = renderScreen();

    const input = utils.getByTestId('join-invite-code');
    fireEvent.changeText(input, 'BADCODE1');
    await act(async () => {
      fireEvent(input, 'blur');
    });

    await utils.findByText('Invalid or expired invite code');
    expect(utils.getByTestId('join-household-button').props.accessibilityState?.disabled).toBe(true);
  });

  it('Join button → POST /households/join + fetchHouseholds + "Joined!" Alert', async () => {
    mockRouteParams = { view: 'households' };
    const alertSpy = jest.spyOn(Alert, 'alert');
    get.mockResolvedValueOnce({ data: { valid: true, household_name: 'Beach House' } });
    post.mockResolvedValueOnce({ data: {} });
    const utils = renderScreen();

    const input = utils.getByTestId('join-invite-code');
    fireEvent.changeText(input, 'ABCD1234');
    await act(async () => {
      fireEvent(input, 'blur');
    });
    await utils.findByText("You'll join: Beach House");

    await act(async () => {
      fireEvent.press(utils.getByTestId('join-household-button'));
    });

    expect(post).toHaveBeenCalledWith(
      '/households/join',
      { invite_code: 'ABCD1234' },
      AUTH_HEADERS,
    );
    expect(mockFetchHouseholds).toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('Joined!', 'You have joined the household.');
    alertSpy.mockRestore();
  });

  it('create household → POST /households + fetchHouseholds + "Created!" Alert', async () => {
    mockRouteParams = { view: 'households' };
    const alertSpy = jest.spyOn(Alert, 'alert');
    post.mockResolvedValueOnce({ data: {} });
    const utils = renderScreen();

    fireEvent.changeText(utils.getByTestId('create-household-name'), 'Lake House');
    await act(async () => {
      fireEvent.press(utils.getByText('Create'));
    });

    expect(post).toHaveBeenCalledWith(
      '/households',
      { name: 'Lake House' },
      AUTH_HEADERS,
    );
    expect(mockFetchHouseholds).toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('Created!', 'Household "Lake House" has been created.');
    alertSpy.mockRestore();
  });

  it('create household failure surfaces the server detail via Alert', async () => {
    mockRouteParams = { view: 'households' };
    const alertSpy = jest.spyOn(Alert, 'alert');
    post.mockRejectedValueOnce({ response: { data: { detail: 'Name already taken' } } });
    const utils = renderScreen();

    fireEvent.changeText(utils.getByTestId('create-household-name'), 'Home');
    await act(async () => {
      fireEvent.press(utils.getByText('Create'));
    });

    expect(post).toHaveBeenCalledWith('/households', { name: 'Home' }, AUTH_HEADERS);
    expect(mockFetchHouseholds).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('Error', 'Name already taken');
    alertSpy.mockRestore();
  });

  it('delete account: gated until password + "DELETE", then calls deleteAccount(password)', async () => {
    mockDeleteAccount.mockResolvedValueOnce(undefined);
    const utils = renderScreen();

    // open the dialog
    fireEvent.press(utils.getByTestId('settings-advanced'));
    fireEvent.press(utils.getByTestId('delete-account-button'));
    const confirmBtn = await utils.findByTestId('delete-account-confirm-button');

    // gate: disabled with no password / wrong confirm text
    expect(confirmBtn.props.accessibilityState?.disabled).toBe(true);

    fireEvent.changeText(utils.getByTestId('delete-account-password'), 'hunter2');
    fireEvent.changeText(utils.getByTestId('delete-account-confirm'), 'WRONG');
    await waitFor(() =>
      expect(confirmBtn.props.accessibilityState?.disabled).toBe(true),
    );

    fireEvent.changeText(utils.getByTestId('delete-account-confirm'), 'DELETE');
    await waitFor(() =>
      expect(confirmBtn.props.accessibilityState?.disabled).toBe(false),
    );

    await act(async () => {
      fireEvent.press(confirmBtn);
    });

    expect(mockDeleteAccount).toHaveBeenCalledWith('hunter2');
  });

  it('delete account error surfaces the message and re-enables the form', async () => {
    mockDeleteAccount.mockRejectedValueOnce(new Error('Incorrect password'));
    const utils = renderScreen();

    fireEvent.press(utils.getByTestId('settings-advanced'));
    fireEvent.press(utils.getByTestId('delete-account-button'));
    await utils.findByTestId('delete-account-confirm-button');

    fireEvent.changeText(utils.getByTestId('delete-account-password'), 'wrongpass');
    fireEvent.changeText(utils.getByTestId('delete-account-confirm'), 'DELETE');
    await act(async () => {
      fireEvent.press(utils.getByTestId('delete-account-confirm-button'));
    });

    expect(mockDeleteAccount).toHaveBeenCalledWith('wrongpass');
    await utils.findByText('Incorrect password');
  });

  it('external-devices Switch → updateSmartHomeConfig(hh, {use_external_devices}); reverts + Alerts on failure', async () => {
    mockRouteParams = { view: 'smart_home' };
    const alertSpy = jest.spyOn(Alert, 'alert');
    updateSH.mockRejectedValueOnce(new Error('network'));
    const utils = renderScreen();

    const toggle = await utils.findByTestId('use-external-devices-toggle');
    expect(toggle.props.value).toBe(false);

    await act(async () => {
      fireEvent(toggle, 'valueChange', true);
    });

    expect(updateSH).toHaveBeenCalledWith('hh-1', { use_external_devices: true });
    expect(alertSpy).toHaveBeenCalledWith('Error', 'Could not update device management setting.');
    // optimistic flip reverted back to false
    await waitFor(() => expect(toggle.props.value).toBe(false));
    alertSpy.mockRestore();
  });

  it('primary-node radio → updateSmartHomeConfig(hh, {primary_node_id}) for the tapped node', async () => {
    mockRouteParams = { view: 'smart_home' };
    updateSH.mockResolvedValueOnce({ ...SMART_HOME, primary_node_id: 'node-2' });
    const utils = renderScreen();

    // node-2 is rendered with its room label once smart-home config loads
    const node2 = await utils.findByText('Office (node-2…)');

    await act(async () => {
      fireEvent.press(node2);
    });

    expect(updateSH).toHaveBeenCalledWith('hh-1', { primary_node_id: 'node-2' });
  });

  it('Primary Node rows show the Raspberry Pi for a Pi and the robot for a computer', async () => {
    mockRouteParams = { view: 'smart_home' };
    const utils = renderScreen();
    await waitFor(() => expect(mockListNodes).toHaveBeenCalledWith('hh-1'));
    await waitFor(() =>
      expect(utils.getByTestId('primary-node-kind-node-2').props.accessibilityLabel).toBe('Computer'),
    );
    expect(utils.getByTestId('primary-node-kind-node-1').props.accessibilityLabel).toBe('Raspberry Pi');
  });

  it('Primary Node lists Pis before computers and notes what a computer cannot do (server sends node_kind)', async () => {
    mockRouteParams = { view: 'smart_home' };
    getSH.mockResolvedValue({
      ...SMART_HOME,
      nodes: [
        { node_id: 'mac-1', room: 'Office', online: true, last_seen: null, node_kind: 'desktop' },
        { node_id: 'pi-1', room: 'Kitchen', online: true, last_seen: null, node_kind: null },
      ],
    });
    mockListNodes.mockRejectedValue(new Error('offline'));
    const utils = renderScreen();
    await utils.findByText('Office (mac-1…)');

    const rows = utils.getAllByTestId(/^primary-node-row-/).map((r) => r.props.testID);
    expect(rows).toEqual(['primary-node-row-pi-1', 'primary-node-row-mac-1']);
    expect(utils.getByTestId('primary-node-note-mac-1')).toHaveTextContent(
      "Can't find smart-home devices · runs routines only while it's on",
    );
    expect(utils.queryByTestId('primary-node-note-pi-1')).toBeNull();
  });

  it('Primary Node keeps the server order and shows no note when nothing reports a kind (older server)', async () => {
    mockRouteParams = { view: 'smart_home' };
    getSH.mockResolvedValue({
      ...SMART_HOME,
      nodes: [
        { node_id: 'mac-1', room: 'Office', online: true, last_seen: null },
        { node_id: 'pi-1', room: 'Kitchen', online: true, last_seen: null },
      ],
    });
    mockListNodes.mockRejectedValue(new Error('404'));
    const utils = renderScreen();
    await utils.findByText('Office (mac-1…)');

    const rows = utils.getAllByTestId(/^primary-node-row-/).map((r) => r.props.testID);
    expect(rows).toEqual(['primary-node-row-mac-1', 'primary-node-row-pi-1']);
    expect(utils.queryByTestId(/^primary-node-note-/)).toBeNull();
  });

  it('Primary Node marks a node the server reports offline', async () => {
    mockRouteParams = { view: 'smart_home' };
    getSH.mockResolvedValue({
      ...SMART_HOME,
      nodes: [
        { node_id: 'pi-1', room: 'Kitchen', online: true, last_seen: null },
        { node_id: 'pi-2', room: 'Garage', online: false, last_seen: null },
      ],
    });
    mockListNodes.mockRejectedValue(new Error('404'));
    const utils = renderScreen();
    await utils.findByText('Garage (pi-2…)');

    expect(utils.getByTestId('primary-node-offline-pi-2')).toHaveTextContent('Offline');
    expect(utils.queryByTestId('primary-node-offline-pi-1')).toBeNull();
  });

  it('Primary Node names computers by their name and keeps the room for a Pi', async () => {
    mockRouteParams = { view: 'smart_home' };
    getSH.mockResolvedValue({
      ...SMART_HOME,
      nodes: [
        { node_id: 'pi-1', room: 'Kitchen', online: true, last_seen: null, node_kind: null, name: 'pi-zero' },
        { node_id: 'mac-1', room: 'desktop', online: true, last_seen: null, node_kind: 'desktop', name: 'omarchy' },
        // Older server: the name comes from the household node list.
        { node_id: 'mac-2', room: 'desktop', online: true, last_seen: null, node_kind: 'desktop' },
      ],
    });
    mockListNodes.mockResolvedValue([{ node_id: 'mac-2', node_kind: 'desktop', name: 'macbook' }]);
    const utils = renderScreen();
    await utils.findByText('omarchy (mac-1…)');
    await utils.findByText('macbook (mac-2…)');
    expect(utils.getByText('Kitchen (pi-1…)')).toBeTruthy();
  });
});
