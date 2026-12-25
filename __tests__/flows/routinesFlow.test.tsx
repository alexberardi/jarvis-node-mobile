import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaperProvider } from 'react-native-paper';

import RoutineListScreen from '../../src/screens/Routines/RoutineListScreen';
import { lightTheme } from '../../src/theme';
import { listRoutines, deleteRoutine, runRoutineNow } from '../../src/api/routineApi';
import { getSmartHomeConfig } from '../../src/api/smartHomeApi';
import { consumeChatDraft } from '../../src/navigation/deepLinks';

// L1 FLOW INTEGRATION — the Routines list (was zero coverage): React-Query load +
// card rendering (schedule/trigger/steps), run-on-node (single-node direct run →
// result Alert), swipe→Alert→deleteRoutine→refetch, Advanced→New routine, the say-it box, and error+Retry.
// Real screen + real query state; mocks only the api/auth/navigation leaves.

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const ReactLocal = require('react');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
    useFocusEffect: (cb: any) => ReactLocal.useEffect(() => cb(), []),
  };
});

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh-1', households: [{ id: 'hh-1', name: 'Home', role: 'admin' }] } }),
}));

jest.mock('../../src/api/routineApi', () => ({
  listRoutines: jest.fn(),
  deleteRoutine: jest.fn(),
  runRoutineNow: jest.fn(),
}));
jest.mock('../../src/api/smartHomeApi', () => ({ getSmartHomeConfig: jest.fn() }));
// The Scheduled and Triggers segments are their own screens (tested on their own); stub them here.
jest.mock('../../src/screens/Schedules/ScheduleListScreen', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: () => <Text>scheduled errands</Text> };
});
jest.mock('../../src/screens/Settings/SignalAutomationsScreen', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: (p: { householdId: string }) => <Text>{`triggers for ${p.householdId}`}</Text> };
});
// Kinds for the run-on-node menu's icons (smart-home config carries none).
const mockListNodes = jest.fn().mockResolvedValue([]);
jest.mock('../../src/api/nodeApi', () => ({
  listNodes: (...args: unknown[]) => mockListNodes(...args),
}));

// Expose the swipe delete action without a real gesture (same pattern as memories).
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const ReactLocal = require('react');
  return {
    __esModule: true,
    default: ({ children, renderRightActions }: any) =>
      ReactLocal.createElement(
        ReactLocal.Fragment,
        null,
        children,
        renderRightActions ? renderRightActions({ value: 0 }, { value: 0 }) : null,
      ),
  };
});

const ROUTINE = {
  id: 'r1',
  name: 'Movie night',
  schedule: { type: 'interval', interval_seconds: 3600 },
  trigger_phrases: ['movie time'],
  steps: [{ command: 'a' }, { command: 'b' }],
};

const renderScreen = () => {
  // gcTime: 0 so inactive query caches don't keep a 5-min gc timer alive after
  // the test (which makes `jest` linger without --forceExit).
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PaperProvider theme={lightTheme}>
        <RoutineListScreen />
      </PaperProvider>
    </QueryClientProvider>,
  );
};

describe('Routines list — flow integration (load, run, delete, create)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listRoutines as jest.Mock).mockResolvedValue([ROUTINE]);
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({ nodes: [], primary_node_id: null });
    (deleteRoutine as jest.Mock).mockResolvedValue(undefined);
    (runRoutineNow as jest.Mock).mockResolvedValue({ success: true, message: 'Lights dimmed' });
  });

  it('loads routines and renders the card (name, trigger, steps, schedule)', async () => {
    const { findByText, getByText } = renderScreen();
    await findByText('Movie night');
    // One compact row: quoted phrases, then steps and schedule on one line.
    expect(getByText('\u201cmovie time\u201d')).toBeTruthy();
    expect(getByText('2 steps \u00b7 Every 1h')).toBeTruthy();
    expect(listRoutines).toHaveBeenCalledWith('hh-1');
  });

  it('shows a Simple instruction and runs only on a compatible node', async () => {
    (listRoutines as jest.Mock).mockResolvedValue([{ ...ROUTINE, mode: 'simple', utterance: 'Dim the lights', steps: [] }]);
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({ nodes: [{ node_id: 'old' }, { node_id: 'new' }] });
    mockListNodes.mockResolvedValue([
      { node_id: 'old', capabilities: {} },
      { node_id: 'new', capabilities: { simple_routines: true } },
    ]);
    const alertSpy = jest.spyOn(Alert, 'alert');
    const screen = renderScreen();
    // A Simple routine shows its instruction where an Advanced one shows its step count.
    await screen.findByText(/^Dim the lights/);
    await waitFor(() => expect(screen.getByTestId('routine-run-r1')).toBeEnabled());
    fireEvent.press(screen.getByTestId('routine-run-r1'));
    await waitFor(() => expect(runRoutineNow).toHaveBeenCalledWith('hh-1', 'r1', 'new'));
    alertSpy.mockRestore();
  });

  it('explains that an older node needs an update without dispatching Simple', async () => {
    (listRoutines as jest.Mock).mockResolvedValue([{ ...ROUTINE, mode: 'simple', utterance: 'Play music' }]);
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({ nodes: [{ node_id: 'old' }] });
    mockListNodes.mockResolvedValue([{ node_id: 'old', capabilities: {} }]);
    const alertSpy = jest.spyOn(Alert, 'alert');
    const screen = renderScreen();
    await screen.findByText(/^Play music/);
    await waitFor(() => expect(screen.getByTestId('routine-run-r1')).toBeEnabled());
    fireEvent.press(screen.getByTestId('routine-run-r1'));
    expect(runRoutineNow).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('Update required', expect.stringContaining('Simple'));
    alertSpy.mockRestore();
  });

  it('runs the routine on the only known node and alerts the result', async () => {
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({
      nodes: [{ node_id: 'n1', room: 'Living Room' }],
      primary_node_id: 'n1',
    });
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { findByText, getByTestId } = renderScreen();
    await findByText('Movie night');

    fireEvent.press(getByTestId('routine-run-r1'));

    await waitFor(() => expect(runRoutineNow).toHaveBeenCalledWith('hh-1', 'r1', 'n1'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Movie night', 'Lights dimmed'));
    alertSpy.mockRestore();
  });

  it('shows a working state while run-now is in flight, then clears it', async () => {
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({
      nodes: [{ node_id: 'n1', room: 'Living Room' }],
      primary_node_id: 'n1',
    });
    let resolveRun: (v: unknown) => void = () => {};
    (runRoutineNow as jest.Mock).mockReturnValue(new Promise((r) => { resolveRun = r; }));
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { findByText, getByTestId, findByTestId, queryByTestId } = renderScreen();
    await findByText('Movie night');

    fireEvent.press(getByTestId('routine-run-r1'));

    await findByTestId('routine-running-r1');
    expect(queryByTestId('routine-run-r1')).toBeNull();

    await act(async () => {
      resolveRun({ success: true, status: 'success', message: 'Lights dimmed' });
    });
    await waitFor(() => expect(queryByTestId('routine-running-r1')).toBeNull());
    expect(getByTestId('routine-run-r1')).toBeTruthy();
    alertSpy.mockRestore();
  });

  it('says the routine may still be running when our own long timeout fires', async () => {
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({
      nodes: [{ node_id: 'n1', room: 'Living Room' }],
      primary_node_id: 'n1',
    });
    (runRoutineNow as jest.Mock).mockRejectedValue(
      Object.assign(new Error('timeout of 90000ms exceeded'), { code: 'ECONNABORTED' }),
    );
    const alertSpy = jest.spyOn(Alert, 'alert');
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { findByText, getByTestId } = renderScreen();
    await findByText('Movie night');

    fireEvent.press(getByTestId('routine-run-r1'));

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Still running', expect.any(String)));
    alertSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('swipe-delete → Alert confirm → deleteRoutine → refetch', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { findByText, getByTestId } = renderScreen();
    await findByText('Movie night');
    (listRoutines as jest.Mock).mockClear();

    fireEvent.press(getByTestId('routine-delete-r1'));

    const buttons = alertSpy.mock.calls[0][2] as any[];
    const del = buttons.find((b) => b.text === 'Delete');
    await act(async () => {
      await del.onPress();
    });

    expect(deleteRoutine).toHaveBeenCalledWith('hh-1', 'r1');
    await waitFor(() => expect(listRoutines).toHaveBeenCalled()); // refetch
    alertSpy.mockRestore();
  });

  it('New routine (the step editor) is under the Advanced fold', async () => {
    const { findByText, getByTestId, queryByTestId, getByText } = renderScreen();
    await findByText('Movie night');
    expect(getByText('Several things at once, from one phrase or at a set time.')).toBeTruthy();
    expect(queryByTestId('routine-new')).toBeNull();
    fireEvent.press(getByTestId('routines-advanced'));
    fireEvent.press(getByTestId('routine-new'));
    expect(mockNavigate).toHaveBeenCalledWith('RoutineEdit', {});
  });

  it('the box drafts a new routine in chat', async () => {
    const { findByText, getByTestId, getByText } = renderScreen();
    await findByText('Movie night');
    expect(getByText('Or just say it: “When I say good night, turn off the lights and lock the doors”')).toBeTruthy();
    fireEvent.changeText(getByTestId('routines-say-it-input'), 'movie lights at 8');
    fireEvent.press(getByTestId('routines-say-it-go'));
    expect(consumeChatDraft()).toBe('Make a routine: movie lights at 8');
    expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  });

  it('shows an error + Retry that refetches on failure', async () => {
    (listRoutines as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    const { findByText, getByText } = renderScreen();
    await findByText('Could not load routines.');

    (listRoutines as jest.Mock).mockResolvedValueOnce([ROUTINE]);
    fireEvent.press(getByText('Retry'));
    await findByText('Movie night');
  });
});

describe('Routines list — run-on-node menu kinds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listRoutines as jest.Mock).mockResolvedValue([ROUTINE]);
  });

  it('shows the robot for a computer and the Raspberry Pi for a Pi', async () => {
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({
      nodes: [
        { node_id: 'n1', room: 'Living Room' },
        { node_id: 'agent-1', room: 'Office PC' },
      ],
      primary_node_id: null,
    });
    mockListNodes.mockResolvedValue([
      { node_id: 'n1', install_mode: 'tarball', node_kind: null },
      { node_id: 'agent-1', install_mode: 'desktop-agent', node_kind: 'desktop' },
    ]);
    const { findByText, getByTestId, findByTestId } = renderScreen();
    await findByText('Movie night');
    await waitFor(() => expect(mockListNodes).toHaveBeenCalledWith('hh-1'));

    fireEvent.press(getByTestId('routine-run-r1'));

    const agent = await findByTestId('routine-run-node-kind-agent-1');
    expect(agent.props.accessibilityLabel).toBe('Computer');
    expect(getByTestId('routine-run-node-kind-n1').props.accessibilityLabel).toBe('Raspberry Pi');
  });
});

describe('Routines tab segments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listRoutines as jest.Mock).mockResolvedValue([ROUTINE]);
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({ nodes: [], primary_node_id: null });
  });

  it('switches between routines, scheduled errands and triggers', async () => {
    const screen = renderScreen();
    await screen.findByText('Movie night');
    fireEvent.press(screen.getByTestId('open-schedules'));
    expect(await screen.findByText('scheduled errands')).toBeTruthy();
    expect(screen.queryByTestId('routines-say-it')).toBeNull();
    fireEvent.press(screen.getByTestId('routines-tab-triggers'));
    expect(await screen.findByText('triggers for hh-1')).toBeTruthy();
    fireEvent.press(screen.getByTestId('routines-tab-routines'));
    expect(await screen.findByText('Movie night')).toBeTruthy();
  });
});
