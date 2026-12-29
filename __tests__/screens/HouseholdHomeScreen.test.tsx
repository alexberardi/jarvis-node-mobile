import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import HouseholdHomeScreen from '../../src/screens/Household/HouseholdHomeScreen';
import { lightTheme } from '../../src/theme';
import authApi from '../../src/api/authApi';
import { listNodes } from '../../src/api/nodeApi';
import { getSetupChecklist } from '../../src/api/householdSettingsApi';
import type { ChecklistStep } from '../../src/utils/checklist';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(cb, [cb]);
  },
}));
jest.mock('../../src/api/authApi', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn() }));
jest.mock('../../src/api/householdSettingsApi', () => ({ getSetupChecklist: jest.fn() }));

// jarvisd's GET …/setup-checklist answer: each step's id and state.
const setup = (over: Partial<Record<ChecklistStep['id'], Partial<ChecklistStep>>> = {}) => {
  const items: ChecklistStep[] = (['phone', 'family', 'inbox', 'speaker', 'computer', 'voice'] as const).map((id) => ({
    id, state: id === 'voice' ? 'locked' : 'todo', ...(id === 'family' ? { count: 1 } : {}), ...over[id],
  }));
  return { items, done: items.filter((i) => i.state === 'done').length, total: items.length };
};

const mockSwitchHousehold = jest.fn();
let mockAuthState: any;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: mockAuthState, switchHousehold: mockSwitchHousehold }),
}));

const renderScreen = () =>
  render(
    <PaperProvider theme={lightTheme}>
      <HouseholdHomeScreen />
    </PaperProvider>,
  );

describe('HouseholdHomeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = {
      accessToken: 'tok',
      user: { id: 1, username: 'alex' },
      households: [
        { id: 'hh-1', name: 'Avery Household', role: 'admin' },
        { id: 'hh-2', name: 'Cabin', role: 'member' },
      ],
      activeHouseholdId: 'hh-1',
    };
    (authApi.get as jest.Mock).mockResolvedValue({ data: [{}, {}, {}] });
    (listNodes as jest.Mock).mockResolvedValue([{ online: true }, { online: false }]);
    (getSetupChecklist as jest.Mock).mockResolvedValue(setup());
  });

  it('shows the active household and live tile counts', async () => {
    const utils = renderScreen();
    expect(utils.getAllByText('Avery Household')).toHaveLength(1);
    await waitFor(() => expect(utils.getByText('1 of 2 online')).toBeTruthy());
    expect(utils.getByText('3 in this home')).toBeTruthy();
    expect(authApi.get).toHaveBeenCalledWith('/households/hh-1/members', { headers: { Authorization: 'Bearer tok' } });
    expect(listNodes).toHaveBeenCalledWith('hh-1');
  });

  it('opens each section of the household editor for the active household', () => {
    const utils = renderScreen();
    const cases: [string, string][] = [
      ['household-home-row-presence', 'presence'],
      ['household-home-row-calls', 'calls'],
    ];
    for (const [id, section] of cases) {
      fireEvent.press(utils.getByTestId(id));
      expect(mockNavigate).toHaveBeenLastCalledWith('HouseholdEdit', {
        householdId: 'hh-1',
        householdName: 'Avery Household',
        section,
      });
    }
  });

  it('opens the simple setup screens: Your home, Privacy, Accounts, Use Jarvis in other apps', () => {
    const utils = renderScreen();
    const cases: [string, string][] = [
      ['household-tile-your-home', 'YourHome'],
      ['household-tile-privacy', 'Privacy'],
      ['household-tile-accounts', 'Accounts'],
      ['household-tile-other-apps', 'OtherApps'],
    ];
    for (const [id, route] of cases) {
      fireEvent.press(utils.getByTestId(id));
      expect(mockNavigate).toHaveBeenLastCalledWith(route);
    }
    expect(utils.queryByTestId('household-tile-connectors')).toBeNull();
    expect(utils.queryByTestId('household-tile-access-tokens')).toBeNull();
  });

  it('shows Updates and health to the person who set up Jarvis only', () => {
    expect(renderScreen().queryByTestId('household-tile-updates')).toBeNull();
    mockAuthState = { ...mockAuthState, user: { ...mockAuthState.user, is_superuser: true } };
    const utils = renderScreen();
    fireEvent.press(utils.getByTestId('household-tile-updates'));
    expect(mockNavigate).toHaveBeenLastCalledWith('UpdatesHealth');
  });

  it('routes the other entries: nodes, people, smart home (triggers live in Routines now)', () => {
    const utils = renderScreen();
    fireEvent.press(utils.getByTestId('household-tile-nodes'));
    expect(mockNavigate).toHaveBeenLastCalledWith('NodeList');
    fireEvent.press(utils.getByTestId('household-tile-members'));
    expect(mockNavigate).toHaveBeenLastCalledWith('People');
    fireEvent.press(utils.getByTestId('household-tile-checkin'));
    expect(mockNavigate).toHaveBeenLastCalledWith('Checkin');
    fireEvent.press(utils.getByTestId('household-home-row-smart-home'));
    expect(mockNavigate).toHaveBeenLastCalledWith('Settings', { view: 'smart_home' });
    expect(utils.queryByTestId('household-home-row-automations')).toBeNull();
  });

  it('switches household from the title menu, and offers join/create', async () => {
    const utils = renderScreen();
    fireEvent.press(utils.getByTestId('household-switcher'));
    fireEvent.press(await utils.findByTestId('household-switch-hh-2'));
    expect(mockSwitchHousehold).toHaveBeenCalledWith('hh-2');

    fireEvent.press(utils.getByTestId('household-switcher'));
    fireEvent.press(await utils.findByTestId('household-join-create'));
    expect(mockNavigate).toHaveBeenLastCalledWith('Settings', { view: 'households' });
  });

  it('with no household, offers only join or create', () => {
    mockAuthState = { ...mockAuthState, households: [], activeHouseholdId: null };
    const utils = renderScreen();
    expect(utils.queryByTestId('household-tile-your-home')).toBeNull();
    fireEvent.press(utils.getByText('Join or create a household'));
    expect(mockNavigate).toHaveBeenLastCalledWith('Settings', { view: 'households' });
    expect(utils.queryByTestId('checklist-card')).toBeNull();
  });

  describe('Get more out of Jarvis', () => {
    beforeEach(async () => {
      await AsyncStorage.clear();
    });

    it("greets the member and shows jarvisd's checklist with its count and the open voice item", async () => {
      (getSetupChecklist as jest.Mock).mockResolvedValue(
        setup({ family: { state: 'done', count: 3 }, computer: { state: 'done' }, voice: { state: 'todo' } }),
      );
      const utils = renderScreen();
      expect(utils.getByText('Hi, alex')).toBeTruthy();
      await waitFor(() => expect(utils.getByTestId('checklist-card')).toBeTruthy());
      expect(utils.getByText('Get more out of Jarvis')).toBeTruthy();
      // phone, family (3 people) and computer are done; inbox and speaker are not.
      expect(utils.getByTestId('checklist-count')).toHaveTextContent('3 of 6');
      expect(utils.getByText('Joined Avery Household')).toBeTruthy();
      expect(utils.getByText('3 people in your home')).toBeTruthy();
      expect(utils.getByTestId('checklist-cta-voice')).toBeTruthy();
      expect(utils.queryByTestId('checklist-cta-computer')).toBeNull();
      expect(getSetupChecklist).toHaveBeenCalledWith('hh-1');
    });

    it('each button opens its screen', async () => {
      (authApi.get as jest.Mock).mockResolvedValue({ data: [{}] });
      (listNodes as jest.Mock).mockResolvedValue([]);
      const utils = renderScreen();
      await waitFor(() => expect(utils.getByTestId('checklist-count')).toHaveTextContent('1 of 6'));
      fireEvent.press(utils.getByTestId('checklist-cta-family'));
      expect(mockNavigate).toHaveBeenLastCalledWith('People');
      fireEvent.press(utils.getByTestId('checklist-cta-inbox'));
      expect(mockNavigate).toHaveBeenLastCalledWith('ConnectPick');
      fireEvent.press(utils.getByTestId('checklist-cta-speaker'));
      expect(mockNavigate).toHaveBeenLastCalledWith('Main', { screen: 'DevicesTab', params: { screen: 'AddDevice' } });
      fireEvent.press(utils.getByTestId('checklist-cta-computer'));
      expect(mockNavigate).toHaveBeenLastCalledWith('AddComputer');
      // No speaker or computer yet: the voice item is locked, with no button.
      expect(utils.getByTestId('checklist-item-voice')).toBeTruthy();
      expect(utils.queryByTestId('checklist-cta-voice')).toBeNull();
    });

    it('the voice item opens Your voice once a speaker exists', async () => {
      (getSetupChecklist as jest.Mock).mockResolvedValue(setup({ speaker: { state: 'done' }, voice: { state: 'todo' } }));
      const utils = renderScreen();
      fireEvent.press(await utils.findByTestId('checklist-cta-voice'));
      expect(mockNavigate).toHaveBeenLastCalledWith('VoiceProfile');
    });

    it('a failed checklist load shows no card: only jarvisd knows the states', async () => {
      (getSetupChecklist as jest.Mock).mockRejectedValue(new Error('down'));
      const utils = renderScreen();
      await waitFor(() => expect(utils.getByText('1 of 2 online')).toBeTruthy());
      expect(utils.queryByTestId('checklist-card')).toBeNull();
    });

    it('a computer that is not online yet says it is waiting', async () => {
      (getSetupChecklist as jest.Mock).mockResolvedValue(setup({ computer: { state: 'waiting', name: 'Study PC' } }));
      const utils = renderScreen();
      expect(await utils.findByText('Waiting for Study PC to come online')).toBeTruthy();
      expect(utils.queryByTestId('checklist-cta-computer')).toBeNull();
    });

    it('Hide for now removes the card and remembers it for this user', async () => {
      const utils = renderScreen();
      fireEvent.press(await utils.findByTestId('checklist-hide'));
      expect(utils.queryByTestId('checklist-card')).toBeNull();
      expect(await AsyncStorage.getItem('checklistHidden:1')).toBe('1');
      utils.unmount();

      const again = renderScreen();
      await waitFor(() => expect(again.getByText('1 of 2 online')).toBeTruthy());
      expect(again.queryByTestId('checklist-card')).toBeNull();
    });
  });
});
