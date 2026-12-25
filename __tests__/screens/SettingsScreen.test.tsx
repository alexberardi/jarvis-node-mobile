import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import SettingsScreen from '../../src/screens/Settings/SettingsScreen';
import { lightTheme } from '../../src/theme';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: { view?: 'you' | 'households' | 'smart_home' } | undefined;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
  }),
  useRoute: () => ({ params: mockRouteParams }),
}));

const mockLogout = jest.fn();
const mockSwitchHousehold = jest.fn();
const mockFetchHouseholds = jest.fn();
const mockSetBiometricEnabled = jest.fn().mockResolvedValue(undefined);
let mockBiometricAvailable = false;

let mockAuthState = {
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

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: mockAuthState,
    logout: mockLogout,
    switchHousehold: mockSwitchHousehold,
    fetchHouseholds: mockFetchHouseholds,
    setBiometricEnabled: mockSetBiometricEnabled,
    biometricAvailable: mockBiometricAvailable,
  }),
}));

jest.mock('../../src/services/pushNotificationService', () => ({
  arePushNotificationsEnabled: jest.fn().mockResolvedValue(false),
  setPushNotificationsEnabled: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/api/voiceProfileApi', () => ({
  getVoiceProfileStatus: jest.fn().mockResolvedValue({ has_profile: true }),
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
    get: jest.fn().mockResolvedValue({ data: [] }),
    post: jest.fn().mockResolvedValue({ data: {} }),
    patch: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  },
}));

jest.mock('../../src/api/smartHomeApi', () => ({
  getSmartHomeConfig: jest.fn().mockResolvedValue({
    device_manager: 'jarvis_direct',
    primary_node_id: 'node-1',
    nodes: [],
  }),
  updateSmartHomeConfig: jest.fn().mockResolvedValue({
    device_manager: 'jarvis_direct',
    primary_node_id: 'node-1',
  }),
}));

jest.mock('../../src/api/channelsApi', () => ({
  listChannels: jest.fn().mockResolvedValue([{ provider: 'discord', online: true, linked: false }]),
}));
jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn().mockResolvedValue([]) }));

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <PaperProvider theme={lightTheme}>{children}</PaperProvider>
    </QueryClientProvider>
  );
};

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = undefined;
    mockBiometricAvailable = false;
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
  });


  const openAdvanced = (utils: ReturnType<typeof render>) =>
    fireEvent.press(utils.getByTestId('settings-advanced'));

  // jarvis-server docs/simple-setup/mockups/PhoneSettings.dc.html, top to bottom.
  it('lists the PhoneSettings rows in the mockup order', async () => {
    mockBiometricAvailable = true;
    const utils = render(<SettingsScreen />, { wrapper });
    await utils.findByText('Jarvis knows your voice');
    const text = JSON.stringify(utils.toJSON());
    const order = [
      'Settings',
      'alex',
      'alex@example.com · Home',
      'Notifications',
      'Read replies out loud',
      'Sign in with',
      'Accounts',
      'Your voice',
      'Home and people',
      'Help',
      'Advanced',
    ].map((t) => text.indexOf(t));
    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // No search on the phone (user decision, 12-24), and no segmented You tabs.
    expect(utils.queryByTestId('you-tab-preferences')).toBeNull();
    expect(utils.queryByPlaceholderText(/search/i)).toBeNull();
  });

  it('opens as Settings: my own rows, not the household list, smart home or moved rows', () => {
    const { getByText, getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Settings')).toBeTruthy();
    expect(getByTestId('settings-section-account')).toBeTruthy();
    expect(queryByTestId('settings-section-household')).toBeNull();
    expect(queryByTestId('settings-section-smart-home')).toBeNull();
    // Memories moved to Household › Knowledge, Phonebook to Household › Phone calls.
    expect(queryByTestId('settings-memories-row')).toBeNull();
    expect(queryByTestId('settings-phonebook-row')).toBeNull();
    expect(queryByTestId('settings-command-feedback-row')).toBeNull();
  });

  it('should render user email/username', () => {
    const { getByText } = render(<SettingsScreen />, { wrapper });

    // Username takes priority over email in the display
    expect(getByText('alex')).toBeTruthy();
  });

  it('should render user email when no username', () => {
    mockAuthState = {
      ...mockAuthState,
      user: { id: 1, email: 'alex@example.com', username: '' },
    };

    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('alex@example.com')).toBeTruthy();
  });

  it('Edit on the profile row opens the display name editor', () => {
    const { getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(queryByTestId('display-name-input')).toBeNull();
    fireEvent.press(getByTestId('settings-profile-edit'));
    expect(getByTestId('display-name-input')).toBeTruthy();
    fireEvent.press(getByTestId('settings-profile-done'));
    expect(queryByTestId('display-name-input')).toBeNull();
  });

  it('Notifications switches push notifications', async () => {
    const push = require('../../src/services/pushNotificationService');
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent(getByTestId('settings-notifications-toggle'), 'valueChange', true);
    await waitFor(() => expect(push.setPushNotificationsEnabled).toHaveBeenCalledWith(true));
  });

  it('Read replies out loud is the auto-play switch, and it is saved', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const { getByTestId, findByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent(getByTestId('auto-play-off'), 'valueChange', true);
    expect(await findByTestId('auto-play-on')).toBeTruthy();
    await waitFor(() =>
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(expect.any(String), 'true'),
    );
  });

  it('shows the biometric sign-in switch only on a capable device', () => {
    const first = render(<SettingsScreen />, { wrapper });
    expect(first.queryByTestId('biometric-login-toggle')).toBeNull();
    first.unmount();

    mockBiometricAvailable = true;
    const { getByTestId } = render(<SettingsScreen />, { wrapper });
    fireEvent(getByTestId('biometric-login-toggle'), 'valueChange', true);
    expect(mockSetBiometricEnabled).toHaveBeenCalledWith(true);
  });

  it('Accounts opens the sign-ins (Credentials) and Your voice the voice profile', async () => {
    const { getByTestId, findByText } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByTestId('settings-accounts-row'));
    expect(mockNavigate).toHaveBeenCalledWith('Main', {
      screen: 'HouseholdTab',
      params: { screen: 'Credentials' },
    });
    expect(await findByText('Jarvis knows your voice')).toBeTruthy();
    fireEvent.press(getByTestId('settings-voice-profile-row'));
    expect(mockNavigate).toHaveBeenCalledWith('VoiceProfile');
  });

  it('Home and people opens the household hub for an admin', () => {
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByTestId('settings-home-and-people-row'));
    expect(mockNavigate).toHaveBeenCalledWith('Main', {
      screen: 'HouseholdTab',
      params: { screen: 'HouseholdHome' },
    });
  });

  it('Home and people shows a member nothing more', () => {
    mockAuthState.activeHouseholdId = 'hh-2'; // a member there
    const { getByTestId, getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Only people who can change things see more here')).toBeTruthy();
    fireEvent.press(getByTestId('settings-home-and-people-row'));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('Help opens the guide', () => {
    const { Linking } = require('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByTestId('settings-help-row'));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\//));
  });

  it('keeps Log Out on the page, outside Advanced, for the Maestro logout subflow', () => {
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByTestId('settings-logout'));
    expect(mockLogout).toHaveBeenCalled();
  });

  it('keeps Advanced closed until tapped; it holds the rest of the old page', async () => {
    const utils = render(<SettingsScreen />, { wrapper });
    const { queryByTestId, getByTestId, getByText, findByTestId } = utils;

    expect(queryByTestId('settings-section-config-url')).toBeNull();
    expect(queryByTestId('delete-account-button')).toBeNull();
    openAdvanced(utils);
    expect(getByTestId('settings-section-config-url')).toBeTruthy();
    expect(getByTestId('settings-section-appearance')).toBeTruthy();
    expect(getByTestId('settings-section-home')).toBeTruthy();
    expect(getByTestId('settings-call-context-row')).toBeTruthy();
    expect(getByTestId('delete-account-button')).toBeTruthy();
    expect(getByText(/Jarvis Mobile v/)).toBeTruthy();
    expect(await findByTestId('channels-card')).toBeTruthy();
  });

  // Every member links their own chat account, so the card is here and not on the
  // household's edit screen, which a plain member cannot open.
  it('shows a plain member the chat channels card', async () => {
    mockAuthState.households = [{ id: 'hh-1', name: 'Home', role: 'member', created_at: '2026-01-01' }];
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);
    expect(await utils.findByTestId('channels-card')).toBeTruthy();
  });

  it('Call details opens its screen', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);
    fireEvent.press(utils.getByTestId('settings-call-context-row'));
    expect(mockNavigate).toHaveBeenCalledWith('CallContext');
  });

  it('should show theme buttons (Light/Dark/System) under Advanced', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    expect(utils.getByText('Appearance')).toBeTruthy();
    fireEvent.press(utils.getByText('Dark'));
    expect(mockSetThemePreference).toHaveBeenCalledWith('dark');
    expect(utils.getByText('Light')).toBeTruthy();
    expect(utils.getByText('System')).toBeTruthy();
  });

  it('shows the server status in the one Server card', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    expect(utils.getByText('Server')).toBeTruthy();
    expect(utils.queryByText('Connection')).toBeNull();
    expect(utils.getByText('Status:')).toBeTruthy();
    expect(utils.getByText('Local')).toBeTruthy();
  });

  it('should show Cloud when isUsingCloud', () => {
    // Override the mock for this test
    const useConfigModule = require('../../src/contexts/ConfigContext');
    const originalUseConfig = useConfigModule.useConfig;
    useConfigModule.useConfig = () => ({
      config: {
        configServiceUrl: 'https://cloud.jarvis.io',
        authBaseUrl: null,
        commandCenterUrl: null,
      },
      isUsingCloud: true,
      manualUrl: null,
      recheck: mockRecheck,
      setManualUrl: mockSetManualUrl,
    });

    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    expect(utils.getByText('Cloud')).toBeTruthy();

    // Restore
    useConfigModule.useConfig = originalUseConfig;
  });

  it('should show service URLs in connection section', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    expect(utils.getByText(/Config:.*192\.168\.1\.100:7700/)).toBeTruthy();
    expect(utils.getByText(/Auth:.*192\.168\.1\.100:7701/)).toBeTruthy();
    expect(utils.getByText(/Command Center:.*192\.168\.1\.100:7703/)).toBeTruthy();
  });

  it('should show a Re-check Connection button that re-resolves the server URL', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    fireEvent.press(utils.getByText('Re-check connection'));
    expect(mockRecheck).toHaveBeenCalled();
    expect(utils.queryByText('Re-discover Services')).toBeNull();
  });

  it('says the server URL is required and does not claim auto-discovery', () => {
    const utils = render(<SettingsScreen />, { wrapper });
    openAdvanced(utils);

    expect(utils.queryByText(/auto-discover/i)).toBeNull();
    expect(utils.getByText(/doesn't search the network/i)).toBeTruthy();
  });

  it('should render Household section', () => {
    mockRouteParams = { view: 'households' };
    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Household')).toBeTruthy();
  });

  it('should render household names', () => {
    mockRouteParams = { view: 'households' };
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByTestId('household-name-hh-1')).toBeTruthy();
    expect(getByTestId('household-name-hh-2')).toBeTruthy();
  });

  it('opens as Households: only the household list with join and create', () => {
    mockRouteParams = { view: 'households' };
    const { getByText, getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Households')).toBeTruthy();
    expect(getByTestId('create-household-name')).toBeTruthy();
    expect(queryByTestId('settings-section-account')).toBeNull();
    expect(queryByTestId('settings-logout')).toBeNull();
    expect(queryByTestId('settings-advanced')).toBeNull();
    // Editing is the Household tab now, so the list has no edit pencil.
    expect(queryByTestId('household-edit-hh-1')).toBeNull();
  });

  it('opens as Smart home with a way into Home Assistant setup', () => {
    mockRouteParams = { view: 'smart_home' };
    const { getByText, getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Smart home')).toBeTruthy();
    expect(queryByTestId('settings-section-account')).toBeNull();
    fireEvent.press(getByTestId('smart-home-connect-ha'));
    expect(mockNavigate).toHaveBeenCalledWith('SmartHomeSetup', { screen: 'SmartHomeSetup' });
  });

  it('should show close button', () => {
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    const closeButton = getByTestId('settings-close');
    expect(closeButton).toBeTruthy();

    fireEvent.press(closeButton);
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('should show Join Another Household section', () => {
    mockRouteParams = { view: 'households' };
    const { getByText, getByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Join Another Household')).toBeTruthy();
    expect(getByTestId('join-invite-code')).toBeTruthy();
  });
});
