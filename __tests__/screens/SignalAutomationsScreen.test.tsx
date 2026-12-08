import React from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import SignalAutomationsScreen from '../../src/screens/Settings/SignalAutomationsScreen';
import { lightTheme } from '../../src/theme';

const mockGet = jest.fn();
const mockSet = jest.fn();

jest.mock('../../src/api/signalAutomationsApi', () => ({
  getSignalAutomations: (...a: any[]) => mockGet(...a),
  setSignalAutomation: (...a: any[]) => mockSet(...a),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

const renderScreen = () =>
  render(
    <SignalAutomationsScreen householdId="hh-1" />,
    { wrapper },
  );

const CATALOG = [
  {
    kind: 'presence.left',
    label: 'I leave home',
    description: 'You left.',
    facts: {},
    example: 'Lock the front door',
    source: 'mobile',
    observed: true,
    instruction: '',
    enabled: false,
    delivery: 'notification',
    push: false,
  },
  {
    kind: 'appt.upcoming',
    label: 'An appointment is coming up',
    description: 'Soon.',
    facts: {},
    example: 'Remind me',
    source: 'calendar_alerts',
    observed: false,
    instruction: 'Old text',
    enabled: true,
    delivery: 'automatic',
    push: false,
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(JSON.parse(JSON.stringify(CATALOG)));
});

it('renders each catalog signal with an active/possible chip', async () => {
  const { getByText, getByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-presence.left'));
  expect(getByText('I leave home')).toBeTruthy();
  expect(getByText('An appointment is coming up')).toBeTruthy();
  expect(getByText('Active')).toBeTruthy(); // presence.left is observed
  expect(getByText('Possible')).toBeTruthy(); // appt.upcoming is not
});

it('loads the current instruction into the input', async () => {
  const { getByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-appt.upcoming'));
  expect(getByTestId('instruction-appt.upcoming').props.value).toBe('Old text');
});

it('the save button reads "Clear" for an empty rule and "Save" once text is typed', async () => {
  const { getByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-presence.left'));
  const card = within(getByTestId('automation-presence.left'));
  // Empty instruction → the action clears; label is "Clear".
  expect(card.getByText('Clear')).toBeTruthy();
  fireEvent.changeText(getByTestId('instruction-presence.left'), 'Lock the door');
  // Now dirty with text → label flips to "Save".
  await waitFor(() => expect(card.getByText('Save')).toBeTruthy());
});

it('saves a typed instruction with the enable toggle + delivery via the API', async () => {
  mockSet.mockResolvedValue({
    instruction: 'Lock the door',
    enabled: true,
    delivery: 'notification',
    cleared: false,
  });
  const { getByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-presence.left'));

  fireEvent.changeText(getByTestId('instruction-presence.left'), 'Lock the door');
  fireEvent(getByTestId('enabled-presence.left'), 'valueChange', true);
  fireEvent.press(getByTestId('save-presence.left'));

  await waitFor(() =>
    // presence.left seeded with delivery "notification"; unchanged here.
    expect(mockSet).toHaveBeenCalledWith(
      'hh-1',
      'presence.left',
      'Lock the door',
      true,
      'notification',
      false,
    ),
  );
});

it('changing Delivery to Automatic makes the card dirty and saves that choice', async () => {
  mockSet.mockResolvedValue({
    instruction: 'Old text',
    enabled: true,
    delivery: 'notification',
    cleared: false,
  });
  const { getByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-appt.upcoming'));

  // appt.upcoming seeds delivery "automatic"; flip it to "notification".
  fireEvent.press(getByTestId('delivery-notification-appt.upcoming'));
  fireEvent.press(getByTestId('save-appt.upcoming'));

  await waitFor(() =>
    expect(mockSet).toHaveBeenCalledWith(
      'hh-1',
      'appt.upcoming',
      'Old text',
      true,
      'notification',
      false,
    ),
  );
});

it('a push alone is a rule: the switch turns it on and saves without an instruction', async () => {
  mockSet.mockResolvedValue({
    instruction: '',
    enabled: true,
    delivery: 'notification',
    push: true,
    cleared: false,
  });
  const { getByTestId, queryByTestId } = renderScreen();
  await waitFor(() => getByTestId('automation-presence.left'));
  // How to act only matters with an instruction.
  expect(queryByTestId('delivery-automatic-presence.left')).toBeNull();
  fireEvent(getByTestId('push-presence.left'), 'valueChange', true);
  expect(getByTestId('enabled-presence.left').props.value).toBe(true);
  fireEvent.press(getByTestId('save-presence.left'));
  await waitFor(() =>
    expect(mockSet).toHaveBeenCalledWith('hh-1', 'presence.left', '', true, 'notification', true),
  );
});

it('shows an error + retry when loading fails', async () => {
  mockGet.mockRejectedValueOnce(new Error('boom'));
  const { getByText } = renderScreen();
  await waitFor(() => expect(getByText('Could not load triggers.')).toBeTruthy());
});
