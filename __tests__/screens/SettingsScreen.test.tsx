import React from 'react';
import { render, fireEvent, waitFor, within } from '@testing-library/react-native';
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

  // Every member links their own chat account, so the card is here and not on the
  // household's edit screen, which a plain member cannot open.
  it('shows a plain member the chat channels card', async () => {
    mockAuthState.households = [{ id: 'hh-1', name: 'Home', role: 'member', created_at: '2026-01-01' }];
    const { findByTestId } = render(<SettingsScreen />, { wrapper });
    expect(await findByTestId('channels-card')).toBeTruthy();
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

  it('should render Account section', () => {
    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Account')).toBeTruthy();
  });

  it('should render Log Out button', () => {
    const { getByText } = render(<SettingsScreen />, { wrapper });

    const logoutButton = getByText('Log Out');
    expect(logoutButton).toBeTruthy();

    fireEvent.press(logoutButton);
    expect(mockLogout).toHaveBeenCalled();
  });

  it('gives Log Out the testID the Maestro logout subflow taps', () => {
    const { getByTestId } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByTestId('settings-logout'));
    expect(mockLogout).toHaveBeenCalled();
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

  it('should show theme buttons (Light/Dark/System) under Preferences', () => {
    const { getByText, getByTestId } = render(<SettingsScreen />, { wrapper });
    fireEvent.press(getByTestId('you-tab-preferences'));

    expect(getByText('Appearance')).toBeTruthy();
    expect(getByText('Light')).toBeTruthy();
    expect(getByText('Dark')).toBeTruthy();
    expect(getByText('System')).toBeTruthy();
  });

  it('should show auto-play TTS switch under Preferences', () => {
    const { getByText, getByTestId } = render(<SettingsScreen />, { wrapper });
    fireEvent.press(getByTestId('you-tab-preferences'));

    expect(within(getByTestId('settings-section-chat')).getByText('Chat')).toBeTruthy();
    expect(getByText('Auto-play responses')).toBeTruthy();
    expect(
      getByText('Automatically speak Jarvis responses aloud'),
    ).toBeTruthy();
  });

  it('shows the server status in the one Server card', () => {
    const { getByText, queryByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Server')).toBeTruthy();
    expect(queryByText('Connection')).toBeNull();
    expect(getByText('Status:')).toBeTruthy();
    expect(getByText('Local')).toBeTruthy();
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

    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Cloud')).toBeTruthy();

    // Restore
    useConfigModule.useConfig = originalUseConfig;
  });

  it('should show service URLs in connection section', () => {
    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText(/Config:.*192\.168\.1\.100:7700/)).toBeTruthy();
    expect(getByText(/Auth:.*192\.168\.1\.100:7701/)).toBeTruthy();
    expect(getByText(/Command Center:.*192\.168\.1\.100:7703/)).toBeTruthy();
  });

  it('should show a Re-check Connection button that re-resolves the server URL', () => {
    const { getByText, queryByText } = render(<SettingsScreen />, { wrapper });

    fireEvent.press(getByText('Re-check connection'));
    expect(mockRecheck).toHaveBeenCalled();
    expect(queryByText('Re-discover Services')).toBeNull();
  });

  it('says the server URL is required and does not claim auto-discovery', () => {
    const { queryByText, getByText } = render(<SettingsScreen />, { wrapper });

    expect(queryByText(/auto-discover/i)).toBeNull();
    expect(getByText(/doesn't search the network/i)).toBeTruthy();
  });

  it('separates the Call details row with a divider like the rows above it', () => {
    const { getByTestId } = render(<SettingsScreen />, { wrapper });
    expect(getByTestId('settings-call-context-divider')).toBeTruthy();
    expect(getByTestId('settings-call-context-row')).toBeTruthy();
  });

  it('splits You into Settings (account, server) and Preferences (this phone)', () => {
    const { getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });
    expect(getByTestId('settings-section-account')).toBeTruthy();
    expect(getByTestId('settings-section-config-url')).toBeTruthy();
    expect(queryByTestId('settings-section-appearance')).toBeNull();
    // Command feedback is gone: nothing on the server read the ratings.
    expect(queryByTestId('settings-command-feedback-row')).toBeNull();

    fireEvent.press(getByTestId('you-tab-preferences'));
    expect(getByTestId('settings-section-appearance')).toBeTruthy();
    expect(getByTestId('settings-section-chat')).toBeTruthy();
    expect(getByTestId('settings-section-privacy')).toBeTruthy();
    expect(queryByTestId('settings-section-account')).toBeNull();
    expect(queryByTestId('settings-section-config-url')).toBeNull();
  });

  it('opens as You: my own cards, not the household list, smart home or moved rows', () => {
    const { getByText, getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('You')).toBeTruthy();
    expect(getByTestId('settings-section-account')).toBeTruthy();
    expect(queryByTestId('settings-section-household')).toBeNull();
    expect(queryByTestId('settings-section-smart-home')).toBeNull();
    // Memories moved to Household › Knowledge, Phonebook to Household › Phone calls.
    expect(queryByTestId('settings-memories-row')).toBeNull();
    expect(queryByTestId('settings-phonebook-row')).toBeNull();
  });

  it('opens as Households: only the household list with join and create', () => {
    mockRouteParams = { view: 'households' };
    const { getByText, getByTestId, queryByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Households')).toBeTruthy();
    expect(getByTestId('create-household-name')).toBeTruthy();
    expect(queryByTestId('settings-section-account')).toBeNull();
    expect(queryByTestId('settings-section-connection')).toBeNull();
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

  it('should show version text', () => {
    const { getByText } = render(<SettingsScreen />, { wrapper });

    expect(getByText(/Jarvis Mobile v/)).toBeTruthy();
  });

  it('should show Join Another Household section', () => {
    mockRouteParams = { view: 'households' };
    const { getByText, getByTestId } = render(<SettingsScreen />, { wrapper });

    expect(getByText('Join Another Household')).toBeTruthy();
    expect(getByTestId('join-invite-code')).toBeTruthy();
  });
});
