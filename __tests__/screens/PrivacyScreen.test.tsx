import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import PrivacyScreen from '../../src/screens/Settings/PrivacyScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/householdSettingsApi';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }) }));
let mockRole = 'admin';
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh', households: [{ id: 'hh', name: 'Home', role: mockRole }] } }),
}));
jest.mock('../../src/api/householdSettingsApi', () => ({
  ...jest.requireActual('../../src/api/householdSettingsApi'),
  getHouseholdSettings: jest.fn(),
  setHouseholdSetting: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><PrivacyScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'admin';
  mocked.getHouseholdSettings.mockResolvedValue({
    'memory.enabled': true,
    'memory.extraction_enabled': true,
    'web_search.enabled': false,
    'pantry.enabled': false,
    'web_scraping.allow_external': false,
  } as api.HouseholdSettings);
  mocked.setHouseholdSetting.mockResolvedValue(undefined);
});

it('shows what Jarvis remembers and shares, and an admin turns web search on', async () => {
  const s = renderScreen();
  const web = await s.findByTestId('switch-web_search.enabled');
  expect(s.getByText('What Jarvis remembers about your home, and what it sends outside it.')).toBeTruthy();
  expect(s.getByTestId('switch-memory.enabled').props.value).toBe(true);
  expect(s.getByTestId('switch-pantry.enabled')).toBeTruthy();
  fireEvent(web, 'valueChange', true);
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'web_search.enabled', true));
  await waitFor(() => expect(s.getByTestId('switch-web_search.enabled').props.value).toBe(true));
});

it('locks learning while memory is off', async () => {
  mocked.getHouseholdSettings.mockResolvedValue({ 'memory.enabled': false, 'memory.extraction_enabled': true } as api.HouseholdSettings);
  const s = renderScreen();
  const learn = await s.findByTestId('switch-memory.extraction_enabled');
  expect(learn.props.value).toBe(false);
  expect(learn.props.disabled).toBe(true);
});

it('shows a save failure', async () => {
  mocked.setHouseholdSetting.mockRejectedValue({ response: { data: { detail: 'Household admin required' } } });
  const s = renderScreen();
  fireEvent(await s.findByTestId('switch-pantry.enabled'), 'valueChange', true);
  expect(await s.findByText('Household admin required')).toBeTruthy();
});

it('a member sees the switches but cannot flip them', async () => {
  mockRole = 'member';
  const s = renderScreen();
  expect((await s.findByTestId('switch-web_search.enabled')).props.disabled).toBe(true);
  expect(s.getByTestId('privacy-shares-admin-note')).toBeTruthy();
});

it('opens Memories', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('privacy-memories-row'));
  expect(mockNavigate).toHaveBeenCalledWith('Memories');
});

it('keeps the outside page reader under Advanced, folded at first', async () => {
  const s = renderScreen();
  await s.findByTestId('switch-web_search.enabled');
  expect(s.queryByTestId('switch-web_scraping.allow_external')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-privacy-toggle'));
  fireEvent(await s.findByTestId('switch-web_scraping.allow_external'), 'valueChange', true);
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'web_scraping.allow_external', true));
});
