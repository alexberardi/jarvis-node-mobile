import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import PeopleScreen, { describeMember } from '../../src/screens/Household/PeopleScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/householdApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }) }));
const mockFetchHouseholds = jest.fn();
const mockGoBack = jest.fn();
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: { activeHouseholdId: 'hh', accessToken: 'tok', user: { id: 1 }, households: [{ id: 'hh' }, { id: 'hh2' }] },
    fetchHouseholds: mockFetchHouseholds,
  }),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../../src/api/householdApi', () => ({
  listHouseholdMembers: jest.fn(),
  updateMember: jest.fn(() => Promise.resolve()),
  removeMember: jest.fn(() => Promise.resolve()),
  listInvites: jest.fn(() => Promise.resolve([])),
  createInvite: jest.fn(),
  revokeInvite: jest.fn(() => Promise.resolve()),
  leaveHousehold: jest.fn(() => Promise.resolve()),
}));

const mocked = api as jest.Mocked<typeof api>;
const member = (over: Partial<api.HouseholdMember>): api.HouseholdMember => ({
  user_id: 2, username: 'riley', email: 'riley@x.io', role: 'member', ...over,
});
const future = new Date(Date.now() + 10 * 86400000);
const past = '2020-01-02T00:00:00';

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><PeopleScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listHouseholdMembers.mockResolvedValue([
    member({ user_id: 1, username: 'sam', display_name: 'Sam', email: 'sam@x.io', role: 'admin' }),
    member({ user_id: 2, display_name: 'Riley', role: 'child' }),
    member({ user_id: 3, username: 'joe', email: 'joe@x.io', role: 'guest', expires_at: future.toISOString(), scopes: ['lights', 'music'] }),
    member({ user_id: 4, username: 'kim', email: 'kim@x.io', role: 'member' }),
  ]);
});

it('lists people in plain words: you, a child, a guest with end date and scopes', async () => {
  const s = renderScreen();
  expect(await s.findByText('Sam (you)')).toBeTruthy();
  expect(s.getByTestId('member-role-1').props.children).toBe('Can change everything');
  expect(s.getByTestId('member-role-2').props.children).toBe("Child · can't buy things or change settings");
  const day = future.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  expect(s.getByTestId('member-role-3').props.children).toBe(`Guest until ${day} · can use lights and music`);
  // No Edit on your own row.
  expect(s.queryByTestId('member-edit-1')).toBeNull();
  expect(s.getByTestId('member-edit-3')).toBeTruthy();
});

it('describes an ended guest and one with no scopes', () => {
  expect(describeMember(member({ role: 'guest', expires_at: past, scopes: [] }))).toBe("Guest · ended · can't use anything yet");
});

it('makes someone a guest with an end date and scopes', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('member-edit-4'));
  fireEvent.press(s.getByTestId('member-role-opt-guest'));
  // A new guest starts with a week and lights and music; add timers.
  fireEvent.press(s.getByTestId('guest-scope-timers'));
  fireEvent.press(s.getByTestId('member-save'));
  await waitFor(() => expect(mocked.updateMember).toHaveBeenCalled());
  const [hh, uid, body, tok] = mocked.updateMember.mock.calls[0];
  expect([hh, uid, tok]).toEqual(['hh', 4, 'tok']);
  expect(body.role).toBe('guest');
  expect(body.scopes).toEqual(['lights', 'music', 'timers']);
  const end = new Date(body.expires_at as string).getTime();
  expect(end).toBeGreaterThan(Date.now() + 6 * 86400000);
  expect(end).toBeLessThan(Date.now() + 8 * 86400000);
});

it("won't save a guest whose end date has passed", async () => {
  mocked.listHouseholdMembers.mockResolvedValue([
    member({ user_id: 1, role: 'admin' }),
    member({ user_id: 5, role: 'guest', expires_at: past, scopes: ['music'] }),
  ]);
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('member-edit-5'));
  expect(s.getByTestId('guest-end-error')).toBeTruthy();
  fireEvent.press(s.getByTestId('member-save'));
  expect(mocked.updateMember).not.toHaveBeenCalled();
  // Changing them to a member needs no date, and sends only the role.
  fireEvent.press(s.getByTestId('member-role-opt-member'));
  fireEvent.press(s.getByTestId('member-save'));
  await waitFor(() => expect(mocked.updateMember).toHaveBeenCalledWith('hh', 5, { role: 'member' }, 'tok'));
});

it('makes a guest a child with only the role', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('member-edit-3'));
  fireEvent.press(s.getByTestId('member-role-opt-child'));
  fireEvent.press(s.getByTestId('member-save'));
  await waitFor(() => expect(mocked.updateMember).toHaveBeenCalledWith('hh', 3, { role: 'child' }, 'tok'));
});

it('removes someone after confirming', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('member-edit-4'));
  fireEvent.press(s.getByTestId('member-remove'));
  const buttons = alert.mock.calls[0][2]!;
  await buttons.find((b) => b.text === 'Remove')!.onPress!();
  expect(mocked.removeMember).toHaveBeenCalledWith('hh', 4, 'tok');
});

it('invites a child with a one-use, one-day code; Guest is not offered', async () => {
  mocked.createInvite.mockResolvedValue({
    id: 9, code: 'ABCD1234', default_role: 'child', max_uses: 1, use_count: 0,
    expires_at: new Date(Date.now() + 86400000).toISOString(), revoked: false, created_at: '',
  });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('invite-create-open'));
  expect(s.getByTestId('invite-role-child')).toBeTruthy();
  expect(s.queryByTestId('invite-role-guest')).toBeNull();
  fireEvent.press(s.getByTestId('invite-role-child'));
  fireEvent.press(s.getByTestId('invite-create-submit'));
  await waitFor(() =>
    expect(mocked.createInvite).toHaveBeenCalledWith('hh', { default_role: 'child', expires_in_days: 1, max_uses: 1 }, 'tok'),
  );
  expect((await s.findByTestId('invite-code-9')).props.children).toBe('ABCD1234');
  expect(s.getByText('Whoever uses this code joins as a child. The code works once and expires in a day.')).toBeTruthy();
  // No link on the answer (an older server): no QR.
  expect(s.queryByTestId('invite-qr')).toBeNull();
});

it("shows the new invite as a QR of the create answer's join link (item 267, as the web's People page)", async () => {
  const url = 'jarvis://join?server=http%3A%2F%2F10.0.0.5%3A7700&code=ABCD1234';
  mocked.createInvite.mockResolvedValue({
    id: 9, code: 'ABCD1234', default_role: 'member', max_uses: 1, use_count: 0,
    expires_at: new Date(Date.now() + 86400000).toISOString(), revoked: false, created_at: '', url,
  });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('invite-create-open'));
  fireEvent.press(s.getByTestId('invite-create-submit'));
  const qr = await s.findByTestId('invite-qr');
  expect(qr.props.accessibilityLabel).toBe('Invite code ABCD1234 for the Jarvis app');
  expect(s.getByText('Scan with the Jarvis app to join, or type the code.')).toBeTruthy();
  expect(s.UNSAFE_getByProps({ value: url })).toBeTruthy();
});

it('lists invite codes under Advanced and revokes one after confirming', async () => {
  mocked.listInvites.mockResolvedValue([
    { id: 10, code: 'ABC123', default_role: 'member', max_uses: null, use_count: 0, expires_at: '2999-01-01T00:00:00Z', revoked: false, created_at: '' },
  ]);
  const alert = jest.spyOn(Alert, 'alert');
  const s = renderScreen();
  await s.findByText('Sam (you)');
  fireEvent.press(s.getByTestId('people-advanced'));
  expect((await s.findByTestId('invite-list-code-10')).props.children).toBe('ABC123');
  fireEvent.press(s.getByTestId('invite-revoke-10'));
  await alert.mock.calls[0][2]!.find((b) => b.text === 'Revoke')!.onPress!();
  expect(mocked.revokeInvite).toHaveBeenCalledWith('hh', 10, 'tok');
});

it('a plain member sees the people but no Edit and no invite', async () => {
  mocked.listHouseholdMembers.mockResolvedValue([member({ user_id: 1, role: 'member' }), member({ user_id: 2, role: 'admin' })]);
  const s = renderScreen();
  await waitFor(() => expect(s.getByTestId('member-role-2')).toBeTruthy());
  expect(s.queryByTestId('member-edit-2')).toBeNull();
  expect(s.queryByTestId('invite-create-open')).toBeNull();
  expect(mocked.listInvites).not.toHaveBeenCalled();
});

it('leaves the household after confirming', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('household-leave'));
  await alert.mock.calls[0][2]!.find((b) => b.text === 'Leave')!.onPress!();
  expect(mocked.leaveHousehold).toHaveBeenCalledWith('hh', 'tok');
  expect(mockFetchHouseholds).toHaveBeenCalled();
  expect(mockGoBack).toHaveBeenCalled();
});
