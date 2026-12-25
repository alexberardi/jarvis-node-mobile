import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import YourHomeScreen from '../../src/screens/Settings/YourHomeScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/householdSettingsApi';
import * as rulesApi from '../../src/api/houseRulesApi';
import { listHouseholdMembers } from '../../src/api/householdApi';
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
jest.mock('../../src/api/houseRulesApi', () => ({ listHouseRules: jest.fn(), addHouseRule: jest.fn(), deleteHouseRule: jest.fn() }));
jest.mock('../../src/api/householdApi', () => ({ listHouseholdMembers: jest.fn() }));
const rules = rulesApi as jest.Mocked<typeof rulesApi>;
const door: rulesApi.HouseRule = {
  id: 'hr_1', text: 'Never unlock the front door.', person_id: null, person_name: null, enforced: true,
  reading: "Everyone: can't unlock the front door.",
  limit: { tools: ['control_device'], actions: ['unlock'], device: 'front door' },
};
const music: rulesApi.HouseRule = {
  id: 'hr_2', text: 'No music on school nights.', person_id: 7, person_name: 'Kai', enforced: false,
  reading: "It's about a time of day. Jarvis can't check this one before acting.", limit: null,
};
const unread = { response: { status: 503, data: { detail: "Jarvis couldn't read the rule just now." } } };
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
  rules.listHouseRules.mockResolvedValue([door, music]);
  rules.addHouseRule.mockResolvedValue(door);
  rules.deleteHouseRule.mockResolvedValue(undefined);
  (listHouseholdMembers as jest.Mock).mockResolvedValue([
    { user_id: 7, username: 'kai', display_name: 'Kai', email: 'k@x', role: 'child' },
    { user_id: 8, username: 'sam', display_name: null, email: 's@x', role: 'member' },
  ]);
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

it('saves the instructions for working on its own, under Advanced', async () => {
  const s = renderScreen();
  await s.findByTestId('switch-goals.enabled');
  expect(s.queryByTestId('house-rules-instructions')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-home-toggle'));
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
  fireEvent.press(s.getByTestId('advanced-home-toggle'));
  expect((await s.findByTestId('house-rules-instructions')).props.editable).toBe(false);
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

describe('house rules', () => {
  it('lists each rule with how Jarvis read it, and says which are guidance only', async () => {
    const s = renderScreen();
    expect(await s.findByText('Never unlock the front door.')).toBeTruthy();
    expect(s.getByText("Everyone: can't unlock the front door.")).toBeTruthy();
    expect(s.getAllByText(/^Guidance only/)).toHaveLength(1);
    expect(s.getByText('Guidance only · for Kai')).toBeTruthy();
    // The technical side waits under Advanced.
    expect(s.queryByText(/control_device/)).toBeNull();
    fireEvent.press(s.getByTestId('advanced-home-toggle'));
    expect(await s.findByText('person: everyone · tools: control_device · actions: unlock · device: front door')).toBeTruthy();
    expect(s.getByText('guidance only: auto-review reads it, nothing blocks on it')).toBeTruthy();
  });

  it('an admin adds a rule for one member', async () => {
    rules.addHouseRule.mockResolvedValue(music);
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-add'));
    expect(s.getByTestId('house-rule-save')).toBeDisabled();
    fireEvent.changeText(s.getByTestId('house-rule-text'), "  Sam can't open the garage. ");
    expect(await s.findByText('Kai')).toBeTruthy();
    fireEvent.press(s.getByText('sam'));
    fireEvent.press(s.getByTestId('house-rule-save'));
    expect(await s.findByText('Rule added as guidance')).toBeTruthy();
    expect(rules.addHouseRule).toHaveBeenCalledWith('hh', "Sam can't open the garage.", 8);
    expect(rules.deleteHouseRule).not.toHaveBeenCalled();
    expect(rules.listHouseRules).toHaveBeenCalledTimes(2);
    expect(s.queryByTestId('house-rule-form')).toBeNull();
  });

  it("says why a rule wasn't saved, and keeps what was typed", async () => {
    rules.addHouseRule.mockRejectedValue(unread);
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-add'));
    fireEvent.changeText(s.getByTestId('house-rule-text'), 'No guests.');
    fireEvent.press(s.getByTestId('house-rule-save'));
    expect(await s.findByText("Jarvis couldn't read the rule just now.")).toBeTruthy();
    expect(s.getByTestId('house-rule-text').props.value).toBe('No guests.');
    expect(rules.addHouseRule).toHaveBeenCalledWith('hh', 'No guests.', null);
  });

  it('an admin removes a rule', async () => {
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-remove-hr_1'));
    expect(await s.findByText('Rule removed')).toBeTruthy();
    expect(rules.deleteHouseRule).toHaveBeenCalledWith('hh', 'hr_1');
  });

  it('an edit saves the new rule, then removes the old one', async () => {
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-edit-hr_2'));
    expect(s.getByTestId('house-rule-text').props.value).toBe('No music on school nights.');
    expect(s.getByTestId('house-rule-save')).toBeDisabled(); // nothing changed yet
    fireEvent.press(s.getByTestId('house-rule-for-everyone'));
    fireEvent.press(s.getByTestId('house-rule-save'));
    expect(await s.findByText('Rule changed')).toBeTruthy();
    expect(rules.addHouseRule).toHaveBeenCalledWith('hh', 'No music on school nights.', null);
    expect(rules.deleteHouseRule).toHaveBeenCalledWith('hh', 'hr_2');
    expect(rules.addHouseRule.mock.invocationCallOrder[0]).toBeLessThan(rules.deleteHouseRule.mock.invocationCallOrder[0]);
  });

  it('a toast that follows another still shows for its own 4 s', async () => {
    jest.useFakeTimers();
    try {
      const s = renderScreen();
      fireEvent.press(await s.findByTestId('house-rule-edit-hr_2'));
      fireEvent.press(s.getByTestId('house-rule-for-everyone'));
      fireEvent.press(s.getByTestId('house-rule-save'));
      expect(await s.findByText('Rule changed')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(3000); });
      fireEvent.press(s.getByTestId('house-rule-remove-hr_1'));
      expect(await s.findByText('Rule removed')).toBeTruthy();
      // Past where the 'Rule changed' timer would have run out.
      await act(async () => { jest.advanceTimersByTime(2000); });
      expect(s.getByText('Rule removed')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(3000); });
      await waitFor(() => expect(s.queryByText('Rule removed')).toBeNull());
    } finally {
      jest.useRealTimers();
    }
  });

  it("an edit Jarvis couldn't read leaves the old rule alone", async () => {
    rules.addHouseRule.mockRejectedValue(unread);
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-edit-hr_1'));
    fireEvent.changeText(s.getByTestId('house-rule-text'), 'Never unlock any door.');
    fireEvent.press(s.getByTestId('house-rule-save'));
    expect(await s.findByTestId('house-rule-error')).toBeTruthy();
    expect(rules.deleteHouseRule).not.toHaveBeenCalled();
    fireEvent.press(s.getByTestId('house-rule-cancel'));
    expect(s.getByText('Never unlock the front door.')).toBeTruthy();
  });

  it("an edit that couldn't remove the old rule says so", async () => {
    rules.deleteHouseRule.mockRejectedValue(new Error('Network Error'));
    const s = renderScreen();
    fireEvent.press(await s.findByTestId('house-rule-edit-hr_1'));
    fireEvent.changeText(s.getByTestId('house-rule-text'), 'Never unlock any door.');
    fireEvent.press(s.getByTestId('house-rule-save'));
    expect(await s.findByText(/the old one is still here/)).toBeTruthy();
  });

  it('a member reads the rules but has no add, edit or remove', async () => {
    mockRole = 'member';
    const s = renderScreen();
    expect(await s.findByText('Never unlock the front door.')).toBeTruthy();
    expect(s.queryByTestId('house-rule-add')).toBeNull();
    expect(s.queryByText('Edit')).toBeNull();
    expect(s.queryByText('Remove')).toBeNull();
  });

  it('a server without house rules shows only the switches', async () => {
    rules.listHouseRules.mockResolvedValue(null);
    const s = renderScreen();
    await s.findByTestId('switch-goals.enabled');
    await waitFor(() => expect(s.queryByTestId('house-rules-list')).toBeNull());
  });
});
