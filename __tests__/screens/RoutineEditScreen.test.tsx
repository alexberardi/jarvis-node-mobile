import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaperProvider } from 'react-native-paper';

import RoutineEditScreen from '../../src/screens/Routines/RoutineEditScreen';
import { lightTheme } from '../../src/theme';
import { getSmartHomeConfig } from '../../src/api/smartHomeApi';
import { createRoutine, getRoutine, getRoutineModes } from '../../src/api/routineApi';

// The controls .maestro/routines.yaml drives by testID: name, trigger phrase, a free-text
// step command (no catalog without a key), save.

const mockGoBack = jest.fn();
let mockParams: { routineId?: string } = {};
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack, setOptions: jest.fn() }),
    useRoute: () => ({ params: mockParams }),
  };
});
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { accessToken: 'tok', activeHouseholdId: 'hh-1' } }),
}));
jest.mock('../../src/api/smartHomeApi', () => ({ getSmartHomeConfig: jest.fn() }));
jest.mock('../../src/api/routineApi', () => ({
  getRoutineModes: jest.fn(),
  createRoutine: jest.fn(),
  deleteRoutine: jest.fn(),
  getRoutine: jest.fn(),
  updateRoutine: jest.fn(),
}));
jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn().mockResolvedValue([]) }));
jest.mock('../../src/components/HelpIcon', () => ({ HelpIcon: () => null }));
jest.mock('../../src/hooks/useNodeKinds', () => ({ useNodeKinds: () => ({}) }));
jest.mock('../../src/hooks/useSettingsSnapshot', () => ({
  useSettingsSnapshot: () => ({
    snapshot: null,
    state: 'needs_k2',
    error: 'No key.',
    resolvedNodeId: 'desk-1',
    refetch: jest.fn(),
    provisionKey: jest.fn(),
  }),
}));

// The step editor is under the Advanced fold: open it (if closed) and turn Fixed steps on or off.
const useSteps = (screen: ReturnType<typeof render>, on = true) => {
  if (!screen.queryByTestId('routine-steps-switch')) fireEvent.press(screen.getByTestId('routine-advanced'));
  fireEvent(screen.getByTestId('routine-steps-switch'), 'valueChange', on);
};

const renderScreen = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PaperProvider theme={lightTheme}>
        <RoutineEditScreen />
      </PaperProvider>
    </QueryClientProvider>,
  );
};

describe('RoutineEditScreen — new routine by testID', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    (getSmartHomeConfig as jest.Mock).mockResolvedValue({
      nodes: [{ node_id: 'desk-1', room: 'desktop', online: true }],
      primary_node_id: 'desk-1',
    });
    (createRoutine as jest.Mock).mockResolvedValue({ id: 'r-1' });
    (getRoutineModes as jest.Mock).mockResolvedValue(['advanced', 'simple']);
  });

  it('creates a routine from the name, trigger, step and save controls', async () => {
    const screen = renderScreen();
    useSteps(screen);

    fireEvent.changeText(screen.getByTestId('routine-name-input'), 'E2E routine');
    fireEvent.changeText(screen.getByTestId('routine-trigger-input'), 'e2e phrase');
    fireEvent.press(screen.getByTestId('routine-trigger-add'));
    expect(screen.getByTestId('routine-trigger-e2e phrase')).toBeTruthy();
    fireEvent.press(screen.getByTestId('routine-add-step'));
    fireEvent.changeText(screen.getByTestId('routine-step-command-0'), 'get_weather');
    await waitFor(() => expect(screen.getByTestId('routine-save-button')).toBeEnabled());
    fireEvent.press(screen.getByTestId('routine-save-button'));

    await waitFor(() => expect(createRoutine).toHaveBeenCalledTimes(1));
    expect(createRoutine).toHaveBeenCalledWith(
      'hh-1',
      expect.objectContaining({
        name: 'E2E routine',
        trigger_phrases: ['e2e phrase'],
        steps: [expect.objectContaining({ command: 'get_weather', label: 'get_weather' })],
      }),
    );
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
  });

  it('saves Simple without steps or an encryption key', async () => {
    const screen = renderScreen();
    fireEvent.changeText(screen.getByTestId('routine-name-input'), 'Good morning');
    fireEvent.changeText(screen.getByTestId('routine-trigger-input'), 'good morning');
    fireEvent.press(screen.getByTestId('routine-trigger-add'));
    fireEvent.changeText(screen.getByTestId('routine-utterance-input'), 'Turn on the lights and play Room Lights.');
    expect(screen.queryByTestId('routine-add-step')).toBeNull();
    expect(screen.queryByTestId('routine-catalog-needs-k2')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('routine-save-button')).toBeEnabled());
    fireEvent.press(screen.getByTestId('routine-save-button'));
    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith('hh-1', expect.objectContaining({
      mode: 'simple', utterance: 'Turn on the lights and play Room Lights.', steps: [],
    })));
  });

  it('preserves both modes and saves the currently selected one', async () => {
    const screen = renderScreen();
    fireEvent.changeText(screen.getByTestId('routine-name-input'), 'Morning');
    fireEvent.changeText(screen.getByTestId('routine-trigger-input'), 'morning shortcut');
    fireEvent.press(screen.getByTestId('routine-trigger-add'));
    fireEvent.changeText(screen.getByTestId('routine-utterance-input'), 'Play the radio');
    useSteps(screen);
    fireEvent.press(screen.getByTestId('routine-add-step'));
    fireEvent.changeText(screen.getByTestId('routine-step-command-0'), 'get_weather');
    useSteps(screen, false);
    expect(screen.getByTestId('routine-utterance-input').props.value).toBe('Play the radio');
    await waitFor(() => expect(screen.getByTestId('routine-save-button')).toBeEnabled());
    fireEvent.press(screen.getByTestId('routine-save-button'));
    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith('hh-1', expect.objectContaining({
      mode: 'simple', utterance: 'Play the radio',
      steps: [expect.objectContaining({ command: 'get_weather' })],
    })));
  });

  it('keeps Advanced usable when an older server does not support Simple', async () => {
    (getRoutineModes as jest.Mock).mockResolvedValue(['advanced']);
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('routine-add-step')).toBeTruthy());
    expect(screen.queryByTestId('routine-utterance-input')).toBeNull();
    expect(screen.getByText('Update the server to use Simple routines.')).toBeTruthy();
  });

  it('keeps the step editor under a closed Advanced fold for a new routine', async () => {
    const screen = renderScreen();
    expect(screen.getByText('Advanced · Step editor and raw steps')).toBeTruthy();
    expect(screen.queryByTestId('routine-steps-switch')).toBeNull();
    expect(screen.queryByTestId('routine-add-step')).toBeNull();
    fireEvent.press(screen.getByTestId('routine-advanced'));
    expect(screen.getByText('Fixed steps')).toBeTruthy();
    expect(screen.queryByTestId('routine-add-step')).toBeNull();
  });

  it('opens the fold for a routine built with steps', async () => {
    mockParams = { routineId: 'r-9' };
    (getRoutine as jest.Mock).mockResolvedValue({
      id: 'r-9', name: 'Movie night', trigger_phrases: ['movie time'], mode: 'advanced',
      steps: [{ command: 'get_weather', label: 'Weather', args: {} }], response_instruction: '', response_length: 'short', schedule: null,
    });
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('routine-add-step')).toBeTruthy());
    expect(screen.getByTestId('routine-steps-switch').props.value).toBe(true);
  });

  it('has no delete button on a new routine', () => {
    const screen = renderScreen();
    expect(screen.queryByTestId('routine-delete-button')).toBeNull();
  });

  it('keeps taps while the keyboard is up, so a button fires on the first tap', () => {
    // With the ScrollView default ('never'), the first tap on a button while the keyboard
    // is up only dismisses the keyboard — the Add tap right after typing a phrase did
    // nothing (e2e run 20261022-231530).
    const screen = renderScreen();
    expect(screen.getByTestId('routine-edit-scroll').props.keyboardShouldPersistTaps).toBe('handled');
  });
});
