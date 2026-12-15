import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import LiveViewScreen from '../../src/screens/Inbox/LiveViewScreen';
import { lightTheme } from '../../src/theme';

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({
    params: { workflowId: 'wf_1', title: 'Needs you: sign in', handOff: 'shop.example wants you to sign in' },
  }),
}));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh-1', user: { id: 7 } } }),
}));

let emit: (e: any) => void = () => {};
const mockControl = jest.fn();
jest.mock('../../src/api/liveApi', () => ({
  ...jest.requireActual('../../src/api/liveApi'),
  streamLive: (_hh: string, _id: string, onEvent: (e: any) => void) => {
    emit = onEvent;
    return new Promise(() => {});
  },
  liveControl: (...args: any[]) => mockControl(...args),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);
const sam = { user_id: 7, name: 'Sam', admin: false };
const carl = { user_id: 3, name: 'Carl', admin: true };

describe('LiveViewScreen', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the hand-off, the page and an admin watching; takes it over, types, hands it back', async () => {
    mockControl.mockResolvedValue({});
    const s = render(<LiveViewScreen />, { wrapper });
    expect(s.getByTestId('live-status').props.children).toBe(
      'Paused: shop.example wants you to sign in. Take over, do it in the page, then hand it back and Jarvis carries on.',
    );
    act(() => {
      emit({ kind: 'frame', jpeg: 'AAAA', width: 1280, height: 800 });
      emit({ kind: 'state', watchers: [sam, carl], held_by: null });
    });
    expect(s.getByText('Carl (household admin) is watching.')).toBeTruthy();
    expect(s.getByTestId('live-frame')).toBeTruthy();

    fireEvent.press(s.getByText('Take over'));
    await waitFor(() => expect(mockControl).toHaveBeenCalledWith('hh-1', 'wf_1', { op: 'take_over' }));
    act(() => emit({ kind: 'state', watchers: [sam, carl], held_by: sam }));
    expect(s.getByTestId('live-status').props.children).toMatch(/^You have control/);

    // A tap on the page is a click there, in the page's pixels.
    const frame = s.getByTestId('live-frame');
    fireEvent(frame, 'layout', { nativeEvent: { layout: { width: 320, height: 200 } } });
    fireEvent(frame, 'pressIn', { nativeEvent: { locationX: 160, locationY: 50 } });
    expect(mockControl).toHaveBeenCalledWith('hh-1', 'wf_1', { op: 'mouse_down', x: 640, y: 200 });

    fireEvent.changeText(s.getByLabelText('Type into the page'), 'me@example.com');
    fireEvent(s.getByLabelText('Type into the page'), 'submitEditing');
    expect(mockControl).toHaveBeenCalledWith('hh-1', 'wf_1', { op: 'text', text: 'me@example.com' });
    fireEvent.press(s.getByText('Enter'));
    expect(mockControl).toHaveBeenCalledWith('hh-1', 'wf_1', { op: 'key', key: 'Enter' });

    mockControl.mockResolvedValue({ resumed: true });
    fireEvent.press(s.getByText('Hand back'));
    expect(await s.findByText('Handed back. Jarvis carries on.')).toBeTruthy();
  });

  it('says when someone else has it and when the errand closed its page', () => {
    const s = render(<LiveViewScreen />, { wrapper });
    act(() => emit({ kind: 'state', watchers: [sam, carl], held_by: carl }));
    expect(s.getByTestId('live-status').props.children).toBe('Carl has taken it over. Jarvis waits until they hand it back.');
    act(() => emit({ kind: 'end' }));
    expect(s.getByTestId('live-ended')).toBeTruthy();
  });
});
