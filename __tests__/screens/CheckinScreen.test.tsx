import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import CheckinScreen, { greeting, hourLabel } from '../../src/screens/Household/CheckinScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/checkinApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok', user: { id: 1, email: 'j@x.io', display_name: 'Jordan Smith' } } }),
}));
jest.mock('../../src/api/checkinApi', () => ({ getCheckin: jest.fn(), putCheckin: jest.fn(), getCheckinDigest: jest.fn() }));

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
const item = (over: Partial<api.CheckinDigestItem>): api.CheckinDigestItem => ({
  id: 1, kind: 'email', title: 'Title', sender: '', why: '', when: '', drafted: false, ...over,
});
const empty: api.CheckinDigest = { needs_you: [], good_to_know: [], filed: 0, brief_at: null };
// The settings live under Advanced: open it, then wait for them.
const openSettings = async (s: ReturnType<typeof renderScreen>, hour = '7 AM') => {
  fireEvent.press(await s.findByTestId('advanced-checkin-toggle'));
  expect(await s.findByText(hour)).toBeTruthy();
};

beforeEach(() => {
  jest.clearAllMocks();
  // 'sms' stands for a source set some other way: kept when saving.
  mocked.getCheckin.mockResolvedValue({ sources: ['sms'], start_hour: 7, end_hour: 22 });
  mocked.putCheckin.mockImplementation(async (_hh, c) => c);
  mocked.getCheckinDigest.mockResolvedValue(empty);
});

it('labels hours', () => {
  expect([0, 7, 12, 13, 24].map(hourLabel)).toEqual(['midnight', '7 AM', 'noon', '1 PM', 'midnight']);
});

it('greets by time of day and first name', () => {
  expect(greeting(new Date(2026, 0, 1, 7), 'Jordan Smith')).toBe('Good morning, Jordan');
  expect(greeting(new Date(2026, 0, 1, 13), undefined)).toBe('Good afternoon');
  expect(greeting(new Date(2026, 0, 1, 19), 'Sam')).toBe('Good evening, Sam');
});

it("shows what needs you and what's good to know, with drafts, reminders and the filed count", async () => {
  mocked.getCheckinDigest.mockResolvedValue({
    needs_you: [
      item({ id: 1, title: "Permission slip for Friday's trip", sender: 'school', drafted: true }),
      item({ id: 2, title: 'Dentist moved to 3 pm', why: 'Update your calendar?', remind_at: '2026-12-26T15:00:00Z' }),
    ],
    good_to_know: [item({ id: 3, title: '2 packages arrive today' })],
    filed: 14,
    brief_at: null,
  });
  const s = renderScreen();
  expect(await s.findByText("Permission slip for Friday's trip")).toBeTruthy();
  expect(s.getByText(/Good (morning|afternoon|evening), Jordan/)).toBeTruthy();
  expect(s.getByText('Needs you')).toBeTruthy();
  expect(s.getByText('From school · Jarvis drafted a reply')).toBeTruthy();
  expect(s.getByText(/^Update your calendar\? · Reminder /)).toBeTruthy();
  expect(s.getByText('Good to know')).toBeTruthy();
  expect(s.getByText('2 packages arrive today')).toBeTruthy();
  expect(s.getByTestId('checkin-filed')).toHaveTextContent('14 items filed, nothing urgent');
  expect(s.queryByTestId('checkin-digest-empty')).toBeNull();
});

it('only shows the groups that have something, and says so when there is nothing', async () => {
  mocked.getCheckinDigest.mockResolvedValue({ ...empty, filed: 1 });
  const s = renderScreen();
  expect(await s.findByText('1 item filed, nothing urgent')).toBeTruthy();
  expect(s.queryByText('Needs you')).toBeNull();
  s.unmount();
  mocked.getCheckinDigest.mockResolvedValue(empty);
  mocked.getCheckin.mockResolvedValue({ sources: [], start_hour: 7, end_hour: 22 });
  const off = renderScreen();
  expect(await off.findByText(/Check-in is off/)).toBeTruthy();
  off.unmount();
  mocked.getCheckin.mockResolvedValue({ sources: ['email'], start_hour: 7, end_hour: 22 });
  const on = renderScreen();
  expect(await on.findByText(/Nothing new yet/)).toBeTruthy();
});

it("says when the digest won't load, and tries again", async () => {
  mocked.getCheckinDigest.mockRejectedValueOnce(new Error('boom'));
  const s = renderScreen();
  expect(await s.findByText("Couldn't load your check-in.")).toBeTruthy();
  fireEvent.press(s.getByText('Try again'));
  expect(await s.findByTestId('checkin-digest-empty')).toBeTruthy();
});

it('keeps the settings, and what each source needs, under Advanced until it is pressed', async () => {
  const s = renderScreen();
  await s.findByTestId('checkin-digest-empty');
  expect(s.queryByTestId('checkin-save')).toBeNull();
  await openSettings(s);
  expect(s.getByText('Other apps')).toBeTruthy();
  expect(s.queryByText(/package/)).toBeNull();
  fireEvent.press(s.getByTestId('checkin-advanced'));
  expect(s.getByText('Needs the Email package on one of your nodes.')).toBeTruthy();
});

it('switches sources on, moves the hours and saves, keeping a source it does not show', async () => {
  const s = renderScreen();
  await openSettings(s);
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
  await openSettings(s, '9 PM');
  fireEvent.press(s.getByTestId('checkin-end_hour-down'));
  expect(s.getByText('Pick an end after the start.')).toBeTruthy();
  expect(s.getByTestId('checkin-save')).toBeDisabled();
  fireEvent.press(s.getByTestId('checkin-end_hour-up'));
  fireEvent.press(s.getByTestId('checkin-end_hour-up'));
  mocked.putCheckin.mockRejectedValue({ response: { data: { detail: 'Not a member of this household' } } });
  fireEvent.press(s.getByTestId('checkin-save'));
  expect(await s.findByText('Not a member of this household')).toBeTruthy();
});
