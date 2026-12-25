import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import CheckinScreen, { hourLabel } from '../../src/screens/Household/CheckinScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/checkinApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok' } }) }));
jest.mock('../../src/api/checkinApi', () => ({ getCheckin: jest.fn(), putCheckin: jest.fn() }));

const mocked = api as jest.Mocked<typeof api>;
let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><CheckinScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  // 'sms' stands for a source set some other way: kept when saving.
  mocked.getCheckin.mockResolvedValue({ sources: ['sms'], start_hour: 7, end_hour: 22 });
  mocked.putCheckin.mockImplementation(async (_hh, c) => c);
});

it('labels hours', () => {
  expect([0, 7, 12, 13, 24].map(hourLabel)).toEqual(['midnight', '7 AM', 'noon', '1 PM', 'midnight']);
});

it('keeps what each source needs under Advanced until it is pressed', async () => {
  const s = renderScreen();
  expect(await s.findByText('7 AM')).toBeTruthy();
  expect(s.getByText('Other apps')).toBeTruthy();
  expect(s.queryByText(/package/)).toBeNull();
  fireEvent.press(s.getByTestId('checkin-advanced'));
  expect(s.getByText('Needs the Email package on one of your nodes.')).toBeTruthy();
});

it('switches sources on, moves the hours and saves, keeping a source it does not show', async () => {
  const s = renderScreen();
  expect(await s.findByText('7 AM')).toBeTruthy();
  expect(s.getByTestId('checkin-save')).toBeDisabled();
  fireEvent(s.getByTestId('checkin-source-email'), 'valueChange', true);
  fireEvent(s.getByTestId('checkin-source-connector'), 'valueChange', true);
  fireEvent.press(s.getByTestId('checkin-start_hour-down'));
  fireEvent.press(s.getByTestId('checkin-end_hour-up'));
  expect(s.getByTestId('checkin-start_hour')).toHaveTextContent('6 AM');
  expect(s.getByTestId('checkin-end_hour')).toHaveTextContent('11 PM');
  fireEvent.press(s.getByTestId('checkin-save'));
  await waitFor(() =>
    expect(mocked.putCheckin).toHaveBeenCalledWith('hh', { sources: ['sms', 'email', 'connector'], start_hour: 6, end_hour: 23 }),
  );
  expect(await s.findByText('Check-in saved.')).toBeTruthy();
});

it("won't save hours that end before they start, and shows the server's error", async () => {
  mocked.getCheckin.mockResolvedValue({ sources: ['email'], start_hour: 21, end_hour: 22 });
  const s = renderScreen();
  await s.findByText('9 PM');
  fireEvent.press(s.getByTestId('checkin-end_hour-down'));
  expect(s.getByText('Pick an end after the start.')).toBeTruthy();
  expect(s.getByTestId('checkin-save')).toBeDisabled();
  fireEvent.press(s.getByTestId('checkin-end_hour-up'));
  fireEvent.press(s.getByTestId('checkin-end_hour-up'));
  mocked.putCheckin.mockRejectedValue({ response: { data: { detail: 'Not a member of this household' } } });
  fireEvent.press(s.getByTestId('checkin-save'));
  expect(await s.findByText('Not a member of this household')).toBeTruthy();
});
