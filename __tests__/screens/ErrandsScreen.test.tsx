import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Alert } from 'react-native';

import { PaperWrapper } from '../testUtils';
import ErrandsScreen from '../../src/screens/Errands/ErrandsScreen';
import { consumeChatDraft, consumePendingIntent } from '../../src/navigation/deepLinks';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh1', households: [{ id: 'hh1', name: 'Home' }] } }),
}));

const mockList = jest.fn();
const mockStop = jest.fn();
jest.mock('../../src/api/tasksApi', () => ({
  ERRAND_KINDS: ['errand', 'plan'],
  listTasks: (...a: unknown[]) => mockList(...a),
  stopTask: (...a: unknown[]) => mockStop(...a),
}));

const task = (over: Record<string, unknown>) => ({
  id: 'x',
  kind: 'errand',
  title: 'T',
  status: 'active',
  detail: '',
  next_at: null,
  updated_at: '2026-12-13T10:00:00Z',
  user_id: 1,
  owner: '',
  can_stop: false,
  ...over,
});

const renderScreen = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperWrapper>
        <ErrandsScreen />
      </PaperWrapper>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  consumeChatDraft();
  consumePendingIntent();
});

it('lists only errands and plans, with Take over on a live one, and no Household tab for members', async () => {
  mockList.mockResolvedValue({
    can_see_household: false,
    tasks: [
      task({ id: 'e1', title: 'Find rain boots', live: true, can_stop: true, detail: 'On step 2 of 4', watched_by: ['Alex'] }),
      task({ id: 'e2', title: 'Compare vets', detail: 'Starting' }),
      task({ id: 'e3', title: 'Order filters', status: 'done' }),
      task({ id: 'sch_1', kind: 'schedule', title: 'Coffee deals', status: 'scheduled' }),
      task({ id: 'w1', kind: 'watch', title: 'Kettle price' }),
    ],
  });
  const s = renderScreen();
  await s.findByText('Find rain boots');
  expect(mockList).toHaveBeenCalledWith('hh1', 'mine');
  expect(s.getByText('Errands')).toBeTruthy();
  expect(s.getByText('Now')).toBeTruthy();
  expect(s.getByText('Done this week')).toBeTruthy();
  expect(s.queryByText('Coffee deals')).toBeNull();
  expect(s.queryByText('Kettle price')).toBeNull();
  expect(s.queryByTestId('errands-scope-household')).toBeNull();
  // The member sees which admin is watching.
  expect(s.getByText('Alex watching')).toBeTruthy();
  expect(s.getByTestId('errand-live-e1')).toBeTruthy();
  expect(s.queryByTestId('errand-live-e2')).toBeNull();
  expect(within(s.getByTestId('errand-live-e1')).getByText('Take over')).toBeTruthy();

  fireEvent.press(s.getByTestId('errand-live-e1'));
  expect(mockNavigate).toHaveBeenCalledWith('Inbox', {
    screen: 'LiveView',
    params: { workflowId: 'e1', title: 'Find rain boots', handOff: undefined },
  });
});

it("an admin's Household tab names the owner, says Watch, and offers no Review", async () => {
  mockList.mockImplementation((_hh: string, scope: string) =>
    Promise.resolve({
      can_see_household: true,
      tasks:
        scope === 'household'
          ? [
              task({ id: 'e1', title: 'Find rain boots', live: true, owner: 'Sam', detail: 'On step 2', watched_by: ['Alex', 'Kim'] }),
              task({ id: 'p1', kind: 'plan', title: 'Book the dentist', status: 'waiting', owner: 'Sam', detail: 'Waiting for an OK' }),
            ]
          : [task({ id: 'p2', kind: 'plan', title: 'My plan', status: 'waiting', detail: 'Waiting for your OK' })],
    }),
  );
  const s = renderScreen();
  await s.findByText('Waiting on you: My plan');
  expect(s.getByTestId('errand-review-p2')).toBeTruthy();

  fireEvent.press(s.getByTestId('errands-scope-household'));
  await s.findByText('Waiting on Sam: Book the dentist');
  expect(mockList).toHaveBeenLastCalledWith('hh1', 'household');
  expect(s.getByText('for Sam · On step 2')).toBeTruthy();
  expect(s.getByText('Alex and Kim watching')).toBeTruthy();
  expect(within(s.getByTestId('errand-live-e1')).getByText('Watch')).toBeTruthy();
  expect(s.queryByTestId('errand-review-p1')).toBeNull();
  expect(s.queryByText('Review')).toBeNull();
});

it('Review on my waiting plan opens the chat', async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'p1', kind: 'plan', title: 'Book it', status: 'waiting' })] });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('errand-review-p1'));
  expect(consumePendingIntent()).toBe('chat');
  expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
});

it('Stop asks first with the plan words, then stops and reloads', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'p1', kind: 'plan', title: 'Book it', status: 'waiting', can_stop: true })] });
  mockStop.mockResolvedValue({ message: 'Discarded.' });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('errand-stop-p1'));
  expect(mockStop).not.toHaveBeenCalled();
  const [title, , buttons] = alert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
  expect(title).toBe('Discard this plan?');
  expect(buttons.map((b) => b.text)).toEqual(['Keep it', 'Discard plan']);
  await act(async () => buttons[1].onPress!());
  expect(mockStop).toHaveBeenCalledWith('hh1', 'plan', 'p1');
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  alert.mockRestore();
});

it('says so when there are none, and the box drafts an errand in chat', async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'sch_1', kind: 'schedule', status: 'scheduled' })] });
  const s = renderScreen();
  await s.findByText('No errands right now');
  fireEvent.changeText(s.getByTestId('errands-say-it-input'), 'rain boots in size 11');
  fireEvent.press(s.getByTestId('errands-say-it-go'));
  expect(consumeChatDraft()).toBe('Errand: rain boots in size 11');
});

it("gives admins the errand settings under Advanced, folded, and members none", async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [] });
  const member = renderScreen();
  await member.findByText('No errands right now');
  expect(member.queryByTestId('errands-advanced')).toBeNull();
  member.unmount();

  mockList.mockResolvedValue({ can_see_household: true, tasks: [] });
  const s = renderScreen();
  await s.findByTestId('errands-advanced');
  expect(s.getByText(/Browser, computer and errand settings/)).toBeTruthy();
  expect(s.queryByTestId('errands-settings')).toBeNull();
  fireEvent.press(s.getByTestId('errands-advanced'));
  fireEvent.press(s.getByTestId('errands-settings'));
  expect(mockNavigate).toHaveBeenCalledWith('HouseholdEdit', { householdId: 'hh1', householdName: 'Home', section: 'jarvis' });
});
