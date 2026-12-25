import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import AccessTokensScreen from '../../src/screens/Household/AccessTokensScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/mcpTokensApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok' } }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../../src/api/mcpTokensApi', () => ({
  listMCPTokens: jest.fn(),
  createMCPToken: jest.fn(),
  revokeMCPToken: jest.fn(),
  mcpUrl: () => 'http://10.0.0.5:7700/cc/api/v0/mcp',
}));

const tok = (over: Partial<api.MCPToken> = {}): api.MCPToken => ({
  id: 'mt_1', name: 'Claude Code', created_at: '2026-12-20T10:00:00Z', expires_at: null, last_used_at: null, ...over,
});

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><AccessTokensScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};
const mocked = api as jest.Mocked<typeof api>;

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listMCPTokens.mockResolvedValue([tok(), tok({ id: 'mt_2', name: 'Cursor', expires_at: '2027-03-01T00:00:00Z', last_used_at: '2026-12-20T10:00:00Z' })]);
});

it('shows the tokens with their use and expiry; the address is under the screen\'s Advanced', async () => {
  const s = renderScreen();
  await s.findByText('Cursor');
  expect(s.queryByTestId('tokens-address')).toBeNull();
  expect(s.getByText(/Never used · Never expires/)).toBeTruthy();
  expect(s.getByText(/Last used .* · Expires/)).toBeTruthy();
});

it('makes a token with an expiry and shows it once', async () => {
  mocked.createMCPToken.mockResolvedValue({ ...tok({ id: 'mt_3', name: 'Laptop' }), token: 'jat_secret' });
  const s = renderScreen();
  await s.findByText('Cursor');
  fireEvent.press(s.getByTestId('tokens-add'));
  fireEvent.changeText(s.getByTestId('token-name'), ' Laptop ');
  fireEvent.press(s.getByTestId('token-expiry-90'));
  fireEvent.press(s.getByTestId('token-create-save'));
  await waitFor(() => expect(mocked.createMCPToken).toHaveBeenCalledWith('hh', 'Laptop', 90));
  expect(await s.findByText('Laptop is ready')).toBeTruthy();
  expect(s.getByTestId('token-value').props.children).toBe('jat_secret');
  // The address goes with it: the assistant needs both.
  expect(s.getByTestId('token-created-address').props.children).toBe('http://10.0.0.5:7700/cc/api/v0/mcp');
});

it('revokes a token after confirming', async () => {
  mocked.revokeMCPToken.mockResolvedValue(undefined);
  const s = renderScreen();
  await s.findByText('Cursor');
  fireEvent.press(s.getByTestId('token-mt_2-revoke'));
  fireEvent.press(await s.findByTestId('tokens-revoke-confirm'));
  await waitFor(() => expect(mocked.revokeMCPToken).toHaveBeenCalledWith('hh', 'mt_2'));
});
