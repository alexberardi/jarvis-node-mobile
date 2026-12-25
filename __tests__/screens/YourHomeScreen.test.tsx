import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import YourHomeScreen from '../../src/screens/Settings/YourHomeScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/householdSettingsApi';
import authApi from '../../src/api/authApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
const mockFetchHouseholds = jest.fn(() => Promise.resolve());
let mockRole = 'admin';
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: { activeHouseholdId: 'hh', accessToken: 'tok', households: [{ id: 'hh', name: 'Avery Household', role: mockRole }] },
    fetchHouseholds: mockFetchHouseholds,
  }),
}));
jest.mock('../../src/api/authApi', () => ({ __esModule: true, default: { patch: jest.fn(), get: jest.fn() } }));
jest.mock('../../src/api/householdSettingsApi', () => ({
  ...jest.requireActual('../../src/api/householdSettingsApi'),
  getHouseholdSettings: jest.fn(),
  setHouseholdSetting: jest.fn(),
  getPersonaPresets: jest.fn(),
  getHouseholdTimezone: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><YourHomeScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'admin';
  mocked.getHouseholdSettings.mockResolvedValue({
    'household.location': 'Springfield, IL',
    'persona.household_prompt': 'Warm.',
    'goals.enabled': false,
    'proposals.enabled': true,
    'errands.autonomous_enabled': false,
    'errands.standing_tasks': true,
    'watches.enabled': false,
    'autonomy.instructions': '',
    'cameras.turn_url': null,
    'cameras.turn_secret': null,
    'cameras.turn_username': null,
    'cameras.turn_credential': null,
  } as unknown as api.HouseholdSettings);
  mocked.setHouseholdSetting.mockResolvedValue(undefined);
  mocked.getPersonaPresets.mockResolvedValue({
    presets: [{ id: 'dry', label: 'Dry', text: 'Dry and witty.' }],
    default_preset_id: 'dry',
    default_text: 'Dry and witty.',
    max_chars: 500,
  });
  (authApi.patch as jest.Mock).mockResolvedValue({ data: {} });
});

it('shows the name, place, voice and house rules; an admin turns goals on', async () => {
  const s = renderScreen();
  const goals = await s.findByTestId('switch-goals.enabled');
  expect(s.getByTestId('household-name-input').props.value).toBe('Avery Household');
  expect(s.getByTestId('household-location-input').props.value).toBe('Springfield, IL');
  expect(s.getByTestId('household-persona-input').props.value).toBe('Warm.');
  // A rule the server doesn't know (browser.enabled here) is left out.
  expect(s.queryByTestId('switch-browser.enabled')).toBeNull();
  fireEvent(goals, 'valueChange', true);
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'goals.enabled', true));
});

it('saves the place, trimmed', async () => {
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('household-location-input'), '  Trenton, NJ ');
  fireEvent.press(s.getByTestId('household-save-location'));
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'household.location', 'Trenton, NJ'));
});

it('a starter loads into the voice box, and Save writes it', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('persona-preset-dry'));
  expect(s.getByTestId('household-persona-input').props.value).toBe('Dry and witty.');
  fireEvent.press(s.getByTestId('household-save-persona'));
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'persona.household_prompt', 'Dry and witty.'));
});

it('renames the household and reloads the list', async () => {
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('household-name-input'), 'Beach House');
  fireEvent.press(s.getByTestId('household-save-name'));
  await waitFor(() =>
    expect(authApi.patch).toHaveBeenCalledWith('/households/hh', { name: 'Beach House' }, { headers: { Authorization: 'Bearer tok' } }),
  );
  expect(mockFetchHouseholds).toHaveBeenCalled();
});

it('saves the rules for acting on its own', async () => {
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('house-rules-instructions'), 'Never spend money.');
  fireEvent.press(s.getByTestId('house-rules-save'));
  await waitFor(() => expect(mocked.setHouseholdSetting).toHaveBeenCalledWith('hh', 'autonomy.instructions', 'Never spend money.'));
});

it('says who sets the notification limits, and keeps the camera server under a folded Advanced', async () => {
  const s = renderScreen();
  await s.findByTestId('switch-goals.enabled');
  expect(s.getByText(/Only the person who set up Jarvis can change these/)).toBeTruthy();
  expect(s.queryByTestId('turn-url-input')).toBeNull();
  expect(s.queryByText(/live view away from home/i)).toBeNull();
  fireEvent.press(s.getByTestId('advanced-home-toggle'));
  expect(await s.findByTestId('advanced-home-body')).toBeTruthy();
});

it('a member reads it all but has no Save buttons', async () => {
  mockRole = 'member';
  const s = renderScreen();
  expect((await s.findByTestId('switch-goals.enabled')).props.disabled).toBe(true);
  expect(s.queryByTestId('household-save-name')).toBeNull();
  expect(s.queryByTestId('household-save-persona')).toBeNull();
  expect(s.queryByTestId('house-rules-save')).toBeNull();
});

it('Advanced shows an admin the camera server card, and a member only the note', async () => {
  const s = renderScreen();
  await s.findByTestId('switch-goals.enabled');
  fireEvent.press(s.getByTestId('advanced-home-toggle'));
  expect(await s.findByTestId('turn-card')).toBeTruthy();
  s.unmount();

  mockRole = 'member';
  const m = renderScreen();
  await m.findByTestId('switch-goals.enabled');
  fireEvent.press(m.getByTestId('advanced-home-toggle'));
  expect(await m.findByText(/A household admin sets it here/)).toBeTruthy();
  expect(m.queryByTestId('turn-card')).toBeNull();
});
