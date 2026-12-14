import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Alert } from 'react-native';

import { PaperWrapper } from '../testUtils';
import TasksScreen from '../../src/screens/Tasks/TasksScreen';
import { consumeChatDraft, consumePendingIntent } from '../../src/navigation/deepLinks';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh1' } }) }));

const mockList = jest.fn();
const mockStop = jest.fn();
jest.mock('../../src/api/tasksApi', () => ({
  listTasks: (...a: unknown[]) => mockList(...a),
  stopTask: (...a: unknown[]) => mockStop(...a),
}));

const task = (over: Record<string, unknown>) => ({
  id: 'x',
  kind: 'schedule',
  title: 'T',
  status: 'scheduled',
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
        <TasksScreen />
      </PaperWrapper>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  consumeChatDraft();
  consumePendingIntent();
});

it('groups tasks, badges only the waiting one, and hides the scope switch from members', async () => {
  mockList.mockResolvedValue({
    can_see_household: false,
    tasks: [
      task({ id: 'p1', kind: 'plan', title: 'Book the dentist', status: 'waiting', detail: 'Waiting for your OK' }),
      task({ id: 'sch_1', title: 'Coffee deals', detail: 'Every Monday at 9:00 AM · Next: Mon Dec 14, 9 AM' }),
      task({ id: 'e1', kind: 'errand', title: 'Order filters', status: 'done', detail: 'Done' }),
    ],
  });
  const s = renderScreen();
  await s.findByText('Book the dentist');
  expect(mockList).toHaveBeenCalledWith('hh1', 'mine');
  for (const h of ['Now', 'Scheduled', 'Done this week']) expect(s.getByText(h)).toBeTruthy();
  expect(s.getAllByText('Needs you')).toHaveLength(1);
  expect(s.getByText('Every Monday at 9:00 AM · Next: Mon Dec 14, 9 AM')).toBeTruthy();
  expect(s.queryByTestId('tasks-scope-household')).toBeNull();
});

it('lets an admin switch to the household and names each owner', async () => {
  mockList.mockImplementation((_hh: string, scope: string) =>
    Promise.resolve({
      can_see_household: true,
      tasks: [task({ id: 'sch_2', title: 'Water plants', owner: scope === 'household' ? 'Sam' : '', detail: 'Daily' })],
    }),
  );
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('tasks-scope-household'));
  await s.findByText('Daily · for Sam');
  expect(mockList).toHaveBeenLastCalledWith('hh1', 'household');
});

it('Edit opens the chat with the task named', async () => {
  const prompt = 'Change my scheduled errand "Coffee deals" (Every Monday, id sch_1): ';
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'sch_1', title: 'Coffee deals', edit_prompt: prompt })] });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('task-edit-sch_1'));
  expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  expect(consumePendingIntent()).toBe('chat');
  expect(consumeChatDraft()).toBe(prompt);
});

it('Stop asks first, then stops and reloads', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'wt_1', kind: 'watch', title: 'Kettle price', status: 'active', can_stop: true })] });
  mockStop.mockResolvedValue({ message: 'Stopped.' });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('task-stop-wt_1'));
  expect(mockStop).not.toHaveBeenCalled();
  const [title, , buttons] = alert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
  expect(title).toBe('Stop this watch?');
  expect(buttons.map((b) => b.text)).toEqual(['Keep it', 'Stop watching']);
  await act(async () => buttons[1].onPress!());
  expect(mockStop).toHaveBeenCalledWith('hh1', 'watch', 'wt_1');
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  alert.mockRestore();
});

it('says so when there is nothing', async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [] });
  const s = renderScreen();
  await s.findByText('Nothing on the go');
});
