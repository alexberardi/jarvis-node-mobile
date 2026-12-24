import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import UpdatesHealthScreen from '../../src/screens/Settings/UpdatesHealthScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/serverHealthApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/api/serverHealthApi', () => ({ getServerHealth: jest.fn(), configServiceUrl: jest.fn() }));
const mocked = api as jest.Mocked<typeof api>;

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><UpdatesHealthScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

const healthy = {
  version: '0.9.3',
  services: { 'jarvis-auth': { healthy: true, error: null }, 'jarvis-tts': { healthy: true, error: null } },
  healthyCount: 2,
  totalCount: 2,
};

beforeEach(() => {
  jest.clearAllMocks();
  mocked.configServiceUrl.mockReturnValue('http://10.0.0.5:7700');
  mocked.getServerHealth.mockResolvedValue(healthy);
});

it('says Jarvis is working, its version, and where to update', async () => {
  const s = renderScreen();
  expect(await s.findByText('Jarvis is working')).toBeTruthy();
  expect(s.getByText('All 2 of its parts answer.')).toBeTruthy();
  expect(s.getByText('This server runs Jarvis Automation 0.9.3.')).toBeTruthy();
  expect(s.getByTestId('update-on-computer')).toBeTruthy();
});

it('says how many parts are down, with their names under a folded Advanced', async () => {
  mocked.getServerHealth.mockResolvedValue({
    ...healthy,
    services: { ...healthy.services, 'jarvis-tts': { healthy: false, error: 'Connection refused' } },
    healthyCount: 1,
  });
  const s = renderScreen();
  expect(await s.findByText("1 of 2 parts aren't answering")).toBeTruthy();
  expect(s.queryByText('jarvis-tts')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-updates-toggle'));
  expect(await s.findByText('jarvis-tts')).toBeTruthy();
  expect(s.getByText('Connection refused')).toBeTruthy();
  expect(s.getByTestId('updates-server-url').props.children).toBe('http://10.0.0.5:7700');
});

it('checks again on the button', async () => {
  const s = renderScreen();
  await s.findByText('Jarvis is working');
  fireEvent.press(s.getByTestId('health-check'));
  await waitFor(() => expect(mocked.getServerHealth).toHaveBeenCalledTimes(2));
});

it('says when the server cannot be reached', async () => {
  mocked.getServerHealth.mockRejectedValue(new Error('Network Error'));
  const s = renderScreen();
  expect(await s.findByText("Couldn't reach your server")).toBeTruthy();
});

it('without a server address, says it cannot check and asks nothing', async () => {
  mocked.configServiceUrl.mockReturnValue(null);
  const s = renderScreen();
  expect(await s.findByText("Can't check from this phone")).toBeTruthy();
  expect(mocked.getServerHealth).not.toHaveBeenCalled();
  expect(s.queryByTestId('health-check')).toBeNull();
});
