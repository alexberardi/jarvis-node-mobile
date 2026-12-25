import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import OtherAppsScreen from '../../src/screens/Household/OtherAppsScreen';
import { lightTheme } from '../../src/theme';
import * as connectors from '../../src/api/connectorsApi';
import * as tokens from '../../src/api/mcpTokensApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok' } }) }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../../src/api/connectorsApi', () => ({
  listConnectors: jest.fn(),
  addConnector: jest.fn(),
  removeConnector: jest.fn(),
  refreshConnector: jest.fn(),
  switchConnectorTool: jest.fn(),
  connectorSignIn: jest.fn(),
}));
jest.mock('../../src/api/mcpTokensApi', () => ({
  listMCPTokens: jest.fn(),
  createMCPToken: jest.fn(),
  revokeMCPToken: jest.fn(),
  mcpUrl: () => 'http://10.0.0.5:7700/cc/api/v0/mcp',
}));

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><OtherAppsScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  (connectors.listConnectors as jest.Mock).mockResolvedValue({ connectors: [], model_warning: '' });
  (tokens.listMCPTokens as jest.Mock).mockResolvedValue([
    { id: 'mt_1', name: 'Claude Code', created_at: '2026-12-20T10:00:00Z', expires_at: null, last_used_at: null },
  ]);
});

it('puts the apps Jarvis uses and the assistants that use Jarvis on one screen', async () => {
  const s = renderScreen();
  expect(await s.findByText('Claude Code')).toBeTruthy();
  expect(await s.findByTestId('connectors-empty')).toBeTruthy();
  expect(s.getByText('Use Jarvis in other apps')).toBeTruthy();
  expect(s.getByText('Apps Jarvis uses')).toBeTruthy();
  expect(s.getByText('Assistants that use Jarvis')).toBeTruthy();
  expect(s.getByTestId('connectors-add')).toBeTruthy();
  expect(s.getByTestId('tokens-add')).toBeTruthy();
});

it('keeps the MCP address under Advanced, folded at first', async () => {
  const s = renderScreen();
  await s.findByText('Claude Code');
  expect(s.queryByTestId('tokens-address')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-other-apps-toggle'));
  expect((await s.findByTestId('tokens-address')).props.children).toBe('http://10.0.0.5:7700/cc/api/v0/mcp');
});
