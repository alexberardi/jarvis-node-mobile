import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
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
  ERRAND_KINDS: ['errand', 'plan'],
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

it('groups jobs, badges only the waiting one, and hides the scope switch from members', async () => {
  mockList.mockResolvedValue({
    can_see_household: false,
    tasks: [
      task({ id: 'w1', kind: 'watch', title: 'Kettle price', status: 'waiting', detail: 'Found one, tell me more?' }),
      task({ id: 'sch_1', title: 'Coffee deals', detail: 'Every Monday at 9:00 AM · Next: Mon Dec 14, 9 AM' }),
      task({ id: 'sch_0', title: 'Order filters', status: 'done', detail: 'Done' }),
    ],
  });
  const s = renderScreen();
  await s.findByText('Kettle price');
  expect(mockList).toHaveBeenCalledWith('hh1', 'mine');
  expect(s.getByText('Jobs Jarvis does on its own')).toBeTruthy();
  expect(s.getByText('Ongoing jobs that Jarvis keeps an eye on for you, and checks in when something needs you.')).toBeTruthy();
  for (const h of ['Now', 'Scheduled', 'Done this week']) expect(s.getByText(h)).toBeTruthy();
  expect(s.getAllByText('Needs you')).toHaveLength(1);
  expect(s.getByText('Every Monday at 9:00 AM · Next: Mon Dec 14, 9 AM')).toBeTruthy();
  expect(s.queryByTestId('tasks-scope-household')).toBeNull();
});

it('leaves errands and plans to the Errands screen', async () => {
  mockList.mockResolvedValue({
    can_see_household: false,
    tasks: [
      task({ id: 'p1', kind: 'plan', title: 'Book the dentist', status: 'waiting' }),
      task({ id: 'e1', kind: 'errand', title: 'Order filters', status: 'active' }),
      task({ id: 'sch_1', title: 'Coffee deals' }),
    ],
  });
  const s = renderScreen();
  await s.findByText('Coffee deals');
  expect(s.queryByText('Book the dentist')).toBeNull();
  expect(s.queryByText('Order filters')).toBeNull();
  expect(s.queryByText('Needs you')).toBeNull();
});

it('the box drafts a new job in chat', async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [] });
  const s = renderScreen();
  await s.findByText('Nothing on the go');
  expect(s.getByText('Or just say it: “Every Sunday, check the school emails for permission slips”')).toBeTruthy();
  fireEvent.changeText(s.getByTestId('tasks-say-it-input'), 'the kettle price');
  fireEvent.press(s.getByTestId('tasks-say-it-go'));
  expect(consumeChatDraft()).toBe('Keep an eye on this for me: the kettle price');
  expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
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

it("a standing task says it runs on its own, and its Stop says the approval goes too", async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const detail = 'Every day at 7:00 AM · Next: Thu Dec 24, 7 AM · Runs on its own';
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'sch_9', title: 'AI news', standing: true, can_stop: true, detail })] });
  const s = renderScreen();
  expect(await s.findByText(detail)).toBeTruthy();
  fireEvent.press(s.getByTestId('task-stop-sch_9'));
  const [title, body] = alert.mock.calls[0] as [string, string];
  expect(title).toBe('Cancel this scheduled errand?');
  expect(body).toContain('what you approved for it is forgotten');
  alert.mockRestore();
});

it('says so when there is nothing', async () => {
  mockList.mockResolvedValue({ can_see_household: false, tasks: [] });
  const s = renderScreen();
  await s.findByText('Nothing on the go');
});

it("lists a goal's errands, plans and watches under it, flags it when one waits, and shows its timeline on request", async () => {
  mockList.mockResolvedValue({
    can_see_household: false,
    tasks: [
      task({
        id: 'gl_1', kind: 'goal', title: 'Used minivan', status: 'active', detail: 'Working on it', can_stop: true,
        timeline: [
          { at: '2026-12-13T11:00:00Z', kind: 'member', text: 'watch the Sienna' },
          { at: '2026-12-12T11:00:00Z', kind: 'ask', text: 'Keep an eye on the Sienna?' },
        ],
      }),
      task({ id: 'pl_1', kind: 'plan', title: 'Narrower search', status: 'waiting', goal_id: 'gl_1', can_stop: true }),
      task({ id: 'wt_1', kind: 'watch', title: 'Sienna price', status: 'active', goal_id: 'gl_1' }),
      // Its goal isn't listed: it stays a row of its own.
      task({ id: 'wt_2', kind: 'watch', title: 'Old watch', status: 'active', goal_id: 'gl_gone' }),
    ],
  });
  const s = renderScreen();
  await s.findByText('Used minivan');
  const kids = s.getByTestId('goal-children-gl_1');
  expect(within(kids).getByText('Narrower search')).toBeTruthy();
  expect(within(kids).getByText('Sienna price')).toBeTruthy();
  expect(within(kids).queryByText('Old watch')).toBeNull();
  expect(s.getAllByText('Narrower search')).toHaveLength(1);
  expect(s.getByText('Old watch')).toBeTruthy();
  // The goal and its waiting plan both say so.
  expect(s.getAllByText('Needs you')).toHaveLength(2);

  expect(s.queryByTestId('goal-timeline-gl_1')).toBeNull();
  fireEvent.press(s.getByText('Show timeline'));
  const tl = s.getByTestId('goal-timeline-gl_1');
  const lines = within(tl).getAllByText(/^(You said|Jarvis asked) · /);
  expect(lines.map((l) => String(l.props.children[0]))).toEqual(['You said', 'Jarvis asked']);
  expect(within(tl).getByText('Keep an eye on the Sienna?')).toBeTruthy();
  fireEvent.press(s.getByText('Hide timeline'));
  expect(s.queryByTestId('goal-timeline-gl_1')).toBeNull();
});

it('Stop on a goal asks with its own words', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockList.mockResolvedValue({ can_see_household: false, tasks: [task({ id: 'gl_1', kind: 'goal', title: 'Used minivan', status: 'active', can_stop: true })] });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('task-stop-gl_1'));
  const [title, , buttons] = alert.mock.calls[0] as [string, string, { text: string }[]];
  expect(title).toBe('Stop this goal?');
  expect(buttons.map((b) => b.text)).toEqual(['Keep it', 'Stop goal']);
  alert.mockRestore();
});
