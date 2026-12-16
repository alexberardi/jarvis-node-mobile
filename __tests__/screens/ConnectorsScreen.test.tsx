import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';

import ConnectorsScreen from '../../src/screens/Household/ConnectorsScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/connectorsApi';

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

const conn = (over: Partial<api.Connector> = {}): api.Connector => ({
  id: 'cn_1', name: 'Notes', url: 'http://10.0.0.5:9000/mcp', auth: 'none', has_key: false, signed_in: true,
  tools: [
    { name: 'list_notes', description: 'Lists notes.', read_only: true, on: true, checkin: false, checkin_ok: true },
    { name: 'add_note', description: 'Adds a note.', read_only: false, on: true, checkin: false, checkin_ok: false },
  ],
  last_error: '', created_at: '2026-12-15T10:00:00Z', ...over,
});

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    // As App.tsx nests them: dialogs in Paper's Portal render outside the QueryClientProvider.
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><ConnectorsScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};
const mocked = api as jest.Mocked<typeof api>;

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listConnectors.mockResolvedValue({ connectors: [conn()], model_warning: '' });
  mocked.switchConnectorTool.mockResolvedValue(conn());
});

it('lists a connector and switches one of its tools off', async () => {
  const s = renderScreen();
  expect(await s.findByText('2 of 2 tools on')).toBeTruthy();
  expect(s.getByText('No sign-in')).toBeTruthy();
  expect(s.queryByTestId('connectors-warning')).toBeNull();
  fireEvent.press(s.getByTestId('connector-cn_1-tools'));
  expect(s.getByText('Read-only')).toBeTruthy();
  fireEvent(s.getByTestId('connector-tool-add_note'), 'valueChange', false);
  await waitFor(() => expect(mocked.switchConnectorTool).toHaveBeenCalledWith('hh', 'cn_1', 'add_note', { on: false }));
  // Only a tool that just reads, with nothing to fill in, can go in the check-in.
  expect(s.queryByTestId('connector-checkin-add_note')).toBeNull();
  fireEvent(s.getByTestId('connector-checkin-list_notes'), 'valueChange', true);
  await waitFor(() => expect(mocked.switchConnectorTool).toHaveBeenCalledWith('hh', 'cn_1', 'list_notes', { checkin: true }));
});

it('shows the server’s small-model warning', async () => {
  mocked.listConnectors.mockResolvedValue({ connectors: [conn()], model_warning: 'You have 14 connector tools on.' });
  const s = renderScreen();
  expect(await s.findByText('You have 14 connector tools on.')).toBeTruthy();
});

it('adds a connector and shows the server’s refusal', async () => {
  mocked.listConnectors.mockResolvedValue({ connectors: [], model_warning: '' });
  mocked.addConnector.mockRejectedValueOnce({ response: { data: { detail: "Couldn't reach the server or list its tools: 401" } } });
  const s = renderScreen();
  await s.findByTestId('connectors-empty');
  fireEvent.press(s.getByTestId('connectors-add'));
  fireEvent.changeText(s.getByTestId('connector-name'), 'Tasks');
  fireEvent.changeText(s.getByTestId('connector-url'), ' http://10.0.0.5:8000/mcp ');
  fireEvent.changeText(s.getByTestId('connector-key'), 'k1');
  fireEvent.press(s.getByTestId('connector-add-save'));
  expect(await s.findByText(/list its tools: 401/)).toBeTruthy();
  expect(mocked.addConnector).toHaveBeenCalledWith('hh', { name: 'Tasks', url: 'http://10.0.0.5:8000/mcp', key: 'k1' });
});

it('signs in through the in-app browser and reloads the list', async () => {
  mocked.listConnectors.mockResolvedValue({ connectors: [conn({ auth: 'oauth', signed_in: false, tools: [] })], model_warning: '' });
  mocked.connectorSignIn.mockResolvedValue('https://auth.example/authorize?state=s');
  (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'success', url: 'jarvis://auth-complete?connector_id=cn_1' });
  const s = renderScreen();
  expect(await s.findByText('Needs sign-in')).toBeTruthy();
  fireEvent.press(s.getByTestId('connector-cn_1-sign-in'));
  await waitFor(() => expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith('https://auth.example/authorize?state=s', 'jarvis://auth-complete'));
  await waitFor(() => expect(mocked.listConnectors).toHaveBeenCalledTimes(2));
});

it('asks for a client id when the server cannot register Jarvis, then signs in with it', async () => {
  mocked.listConnectors.mockResolvedValue({ connectors: [conn({ auth: 'oauth', signed_in: false, tools: [] })], model_warning: '' });
  const callback = 'https://jarvis.example/api/v0/connectors/oauth/callback';
  mocked.connectorSignIn
    .mockRejectedValueOnce({ response: { status: 409, data: { code: 'connector_no_registration', callback_url: callback, detail: 'x' } } })
    .mockResolvedValueOnce('https://auth.example/authorize?state=s');
  (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'success', url: 'jarvis://auth-complete?connector_id=cn_1' });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('connector-cn_1-sign-in'));
  expect(await s.findByText(callback)).toBeTruthy();
  expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
  fireEvent.changeText(s.getByTestId('connector-client-id'), ' cid-9 ');
  fireEvent.press(s.getByTestId('connector-client-sign-in'));
  await waitFor(() => expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith('https://auth.example/authorize?state=s', 'jarvis://auth-complete'));
  expect(mocked.connectorSignIn).toHaveBeenLastCalledWith('hh', 'cn_1', { client_id: 'cid-9', client_secret: undefined });
  await waitFor(() => expect(s.queryByTestId('connector-client-id')).toBeNull());
});

it('removes a connector after asking', async () => {
  mocked.removeConnector.mockResolvedValue(undefined);
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('connector-cn_1-remove'));
  fireEvent.press(s.getByTestId('connectors-remove-confirm'));
  await waitFor(() => expect(mocked.removeConnector).toHaveBeenCalledWith('hh', 'cn_1'));
});
