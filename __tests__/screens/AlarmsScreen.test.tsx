import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Alert } from 'react-native';

import { PaperWrapper } from '../testUtils';
import AlarmsScreen, { daysText, timeText } from '../../src/screens/Alarms/AlarmsScreen';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const R = jest.requireActual('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useFocusEffect: (cb: () => void) => R.useEffect(cb, [cb]),
  };
});
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh1' } }),
}));
jest.mock('../../src/hooks/useNodeKinds', () => ({
  useNodeKinds: () => ({ n1: { name: 'Bedroom speaker' }, n3: { name: 'Garage' } }),
}));

const mockListNodes = jest.fn();
const mockListCommands = jest.fn();
const mockListRecords = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
jest.mock('../../src/api/commandDataApi', () => ({
  listNodes: (...a: unknown[]) => mockListNodes(...a),
  listCommands: (...a: unknown[]) => mockListCommands(...a),
  listRecords: (...a: unknown[]) => mockListRecords(...a),
  updateRecord: (...a: unknown[]) => mockUpdate(...a),
  deleteRecord: (...a: unknown[]) => mockDelete(...a),
}));

const alarm = (key: string, data: Record<string, unknown>) => ({
  key,
  summary: { title: String(data.time), subtitle: null, icon: 'alarm' },
  data: { alarm_id: key, enabled: true, days: '', label: '', ...data },
});

const nodes = [
  { node_id: 'n1', household_id: 'hh1', room: 'Bedroom' },
  { node_id: 'n2', household_id: 'hh1', room: 'Kitchen' },
  { node_id: 'n3', household_id: 'hh1', room: null },
  { node_id: 'n4', household_id: 'hh1', room: 'Office' },
];

const setup = () => {
  mockListNodes.mockResolvedValue(nodes);
  mockListCommands.mockImplementation(async (id: string) => {
    if (id === 'n3') throw Object.assign(new Error('timeout'), { response: { status: 504 } });
    if (id === 'n4') return [{ command_name: 'timer', mode: 'enabled', storage_name: 'timer' }];
    return [{ command_name: 'alarm', mode: 'enabled', storage_name: 'alarm' }];
  });
  mockListRecords.mockImplementation(async (id: string) => ({
    records:
      id === 'n1'
        ? [alarm('a1', { time: '08:00', days: 'sat', then_briefing: true }), alarm('a2', { time: '06:30', days: 'weekdays' })]
        : [alarm('b1', { time: '07:15', days: '', label: 'Gym', enabled: false })],
    truncated: false,
    count: 1,
  }));
};

const renderScreen = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperWrapper>
        <AlarmsScreen />
      </PaperWrapper>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  setup();
});

it('lists every speaker’s alarms in one list, sorted by time, with the speaker on each row', async () => {
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a2');
  const rows = s.getAllByTestId(/^alarm-n\d-/).map((r) => r.props.testID);
  expect(rows).toEqual(['alarm-n1-a2', 'alarm-n2-b1', 'alarm-n1-a1']);
  expect(within(s.getByTestId('alarm-n1-a2')).getByText('6:30')).toBeTruthy();
  expect(within(s.getByTestId('alarm-n1-a2')).getByText('Weekdays · Bedroom speaker')).toBeTruthy();
  expect(within(s.getByTestId('alarm-n2-b1')).getByText('Gym · Once · Kitchen speaker')).toBeTruthy();
  expect(within(s.getByTestId('alarm-n1-a1')).getByText('Saturday · Bedroom speaker · then the morning briefing')).toBeTruthy();
  // Only speakers with the alarm command are asked for records.
  expect(mockListRecords).toHaveBeenCalledWith('n1', 'alarm');
  expect(mockListRecords).toHaveBeenCalledWith('n2', 'alarm');
  expect(mockListRecords).not.toHaveBeenCalledWith('n4', 'alarm');
  // Only the alarm with then_briefing says so; records without the key keep their old text.
  expect(s.getAllByText(/briefing/i)).toHaveLength(1);
  expect(s.getByLabelText('8:00, Saturday · Bedroom speaker · then the morning briefing. Edit')).toBeTruthy();
  expect(s.getByTestId('alarms-say-it')).toBeTruthy();
});

it('a speaker that does not answer shows a short line and the rest still load', async () => {
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a2');
  expect(s.getByText("Couldn't reach Garage. Its alarms aren't shown.")).toBeTruthy();
});

it('the switch turns an alarm on or off on its own speaker', async () => {
  mockUpdate.mockResolvedValue({ record: {} });
  const s = renderScreen();
  await s.findByTestId('alarm-n2-b1');
  fireEvent(s.getByTestId('alarm-switch-n2-b1'), 'valueChange', true);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith('n2', 'alarm', 'b1', { enabled: true }));
});

it('tapping a row opens the alarm form for that speaker', async () => {
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a1');
  fireEvent.press(s.getByTestId('alarm-n1-a1'));
  expect(mockNavigate).toHaveBeenCalledWith('CommandData', {
    screen: 'DataBrowserEdit',
    params: { nodeId: 'n1', commandName: 'alarm', recordKey: 'a1', title: 'Edit alarm' },
  });
});

it('delete asks first, then deletes on the right speaker', async () => {
  mockDelete.mockResolvedValue(undefined);
  const alert = jest.spyOn(Alert, 'alert');
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a2');
  fireEvent.press(s.getByTestId('alarm-delete-n1-a2'));
  expect(mockDelete).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  buttons.find((b) => b.text === 'Delete alarm')!.onPress!();
  await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('n1', 'alarm', 'a2'));
});

it('+ New asks which speaker when there are several', async () => {
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a2');
  fireEvent.press(s.getByTestId('alarms-new'));
  fireEvent.press(await s.findByTestId('alarms-new-n2'));
  expect(mockNavigate).toHaveBeenCalledWith('CommandData', {
    screen: 'DataBrowserEdit',
    params: { nodeId: 'n2', commandName: 'alarm', title: 'New alarm' },
  });
  // The offline speaker and the one without alarms are not offered.
  expect(s.queryByTestId('alarms-new-n3')).toBeNull();
  expect(s.queryByTestId('alarms-new-n4')).toBeNull();
});

it('+ New goes straight to the form when only one speaker has alarms', async () => {
  mockListNodes.mockResolvedValue([nodes[0]]);
  const s = renderScreen();
  await s.findByTestId('alarm-n1-a2');
  fireEvent.press(s.getByTestId('alarms-new'));
  expect(mockNavigate).toHaveBeenCalledWith('CommandData', {
    screen: 'DataBrowserEdit',
    params: { nodeId: 'n1', commandName: 'alarm', title: 'New alarm' },
  });
});

it('says so when there are no alarms yet', async () => {
  mockListNodes.mockResolvedValue([nodes[0]]);
  mockListRecords.mockResolvedValue({ records: [], truncated: false, count: 0 });
  const s = renderScreen();
  expect(await s.findByText('No alarms yet.')).toBeTruthy();
});

describe('formatting', () => {
  it('time drops the leading zero', () => {
    expect(timeText('06:30')).toBe('6:30');
    expect(timeText('18:05')).toBe('18:05');
    expect(timeText('')).toBe('');
  });
  it('days reads as words', () => {
    expect(daysText('')).toBe('Once');
    expect(daysText('weekdays')).toBe('Weekdays');
    expect(daysText('weekends')).toBe('Weekends');
    expect(daysText('daily')).toBe('Every day');
    expect(daysText('sat')).toBe('Saturday');
    expect(daysText('mon,wed,fri')).toBe('Mon, Wed, Fri');
    // The node stores the days as day names (jarvis-server internal/agent/alarms).
    expect(daysText('mon,tue,wed,thu,fri')).toBe('Weekdays');
    expect(daysText('sun,sat')).toBe('Weekends');
    expect(daysText('sun,mon,tue,wed,thu,fri,sat')).toBe('Every day');
    expect(daysText('sat,sun')).toBe('Weekends');
  });
});

it('does not claim there are no alarms when no speaker answered', async () => {
  mockListNodes.mockResolvedValue([nodes[2]]);
  const s = renderScreen();
  expect(await s.findByText("Couldn't reach Garage. Its alarms aren't shown.")).toBeTruthy();
  expect(s.queryByText('No alarms yet.')).toBeNull();
});
