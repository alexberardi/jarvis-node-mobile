import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';

import AccountsScreen from '../../src/screens/Settings/AccountsScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/accountsApi';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh' } }) }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('../../src/api/accountsApi', () => ({
  listAccounts: jest.fn(),
  startAccountSignIn: jest.fn(),
  signOutAccount: jest.fn(),
  getPendingAccount: jest.fn(),
  confirmAccount: jest.fn(),
  cancelAccount: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;
const browser = WebBrowser.openAuthSessionAsync as jest.Mock;
// What jarvisd's callback ends on after a finished sign-in (jarvis-server #989).
const DONE = 'jarvis://auth-complete?provider=google&confirm=abc';
const LINK_Q = 'Link sam@gmail.com to Sam in Home?';
const EXPIRED = { response: { status: 404, data: { detail: 'That sign-in has expired. Start it again from Accounts.' } } };

const acct = (over: Partial<api.Account>): api.Account => ({
  provider: 'google', label: 'Google', ready: true, signed_in: false, email: '', scopes: [], needs_more: false,
  callback_url: 'http://10.0.0.5:7700/cc/api/v0/accounts/oauth/callback', ...over,
});

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><AccountsScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};
const signInGoogle = async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-google-sign-in'));
  return s;
};

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listAccounts.mockResolvedValue([
    acct({}),
    acct({ provider: 'microsoft', label: 'Microsoft', signed_in: true, email: 'sam@example.com', scopes: ['openid', 'Mail.Read'] }),
  ]);
  mocked.startAccountSignIn.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?state=x');
  mocked.signOutAccount.mockResolvedValue(undefined);
  browser.mockResolvedValue({ type: 'success', url: DONE });
  mocked.getPendingAccount.mockResolvedValue({
    provider: 'google', label: 'Google', email: 'sam@gmail.com', user: 'Sam', household: 'Home',
  });
  mocked.confirmAccount.mockResolvedValue(undefined);
  mocked.cancelAccount.mockResolvedValue(undefined);
});

it('lists the accounts with who is signed in', async () => {
  const s = renderScreen();
  expect(await s.findByText('Signed in as sam@example.com')).toBeTruthy();
  expect(s.getByText('Not signed in')).toBeTruthy();
  expect(s.getByTestId('account-google-sign-in')).toBeTruthy();
  expect(s.getByTestId('account-microsoft-sign-out')).toBeTruthy();
});

it('signs in through the browser and reloads', async () => {
  await signInGoogle();
  await waitFor(() =>
    expect(browser).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=x', 'jarvis://auth-complete'),
  );
  expect(mocked.startAccountSignIn).toHaveBeenCalledWith('hh', 'google');
  await waitFor(() => expect(mocked.listAccounts).toHaveBeenCalledTimes(2));
});

it('asks before linking the finished sign-in, and Link confirms it and reloads', async () => {
  const s = await signInGoogle();
  expect(await s.findByText(LINK_Q)).toBeTruthy();
  expect(s.getByText(/Only link it if you just signed in yourself/)).toBeTruthy();
  expect(mocked.getPendingAccount).toHaveBeenCalledWith('hh', 'abc');
  expect(mocked.confirmAccount).not.toHaveBeenCalled();
  const loads = mocked.listAccounts.mock.calls.length;
  fireEvent.press(s.getByTestId('account-link-confirm'));
  await waitFor(() => expect(mocked.confirmAccount).toHaveBeenCalledWith('hh', 'abc'));
  await waitFor(() => expect(mocked.listAccounts.mock.calls.length).toBeGreaterThan(loads));
  await waitFor(() => expect(s.queryByText(LINK_Q)).toBeNull());
  expect(mocked.cancelAccount).not.toHaveBeenCalled();
});

it('Cancel drops the pending sign-in without linking it', async () => {
  const s = await signInGoogle();
  await s.findByText(LINK_Q);
  fireEvent.press(s.getByTestId('account-link-cancel'));
  await waitFor(() => expect(mocked.cancelAccount).toHaveBeenCalledWith('hh', 'abc'));
  expect(mocked.confirmAccount).not.toHaveBeenCalled();
});

it('a sign-in that came back without a confirm id says it did not finish', async () => {
  browser.mockResolvedValue({ type: 'success', url: 'jarvis://auth-complete?provider=google&error=access_denied' });
  const s = await signInGoogle();
  expect(await s.findByText("The Google sign-in didn't finish. Try again.")).toBeTruthy();
  expect(mocked.getPendingAccount).not.toHaveBeenCalled();
});

it('shows the server detail when the pending sign-in cannot be loaded', async () => {
  mocked.getPendingAccount.mockRejectedValue(EXPIRED);
  const s = await signInGoogle();
  expect(await s.findByText('That sign-in has expired. Start it again from Accounts.')).toBeTruthy();
  expect(mocked.confirmAccount).not.toHaveBeenCalled();
});

it('shows the server detail when linking fails', async () => {
  mocked.confirmAccount.mockRejectedValue(EXPIRED);
  const s = await signInGoogle();
  await s.findByText(LINK_Q);
  fireEvent.press(s.getByTestId('account-link-confirm'));
  expect(await s.findByText('That sign-in has expired. Start it again from Accounts.')).toBeTruthy();
});

it('a closed browser stays quiet and touches no pending sign-in', async () => {
  browser.mockResolvedValue({ type: 'dismiss' });
  const s = await signInGoogle();
  await waitFor(() => expect(mocked.listAccounts).toHaveBeenCalledTimes(2));
  expect(mocked.getPendingAccount).not.toHaveBeenCalled();
  expect(mocked.confirmAccount).not.toHaveBeenCalled();
  expect(mocked.cancelAccount).not.toHaveBeenCalled();
  expect(s.queryByTestId('accounts-error')).toBeNull();
});

it('shows the server refusal when the provider is not set up', async () => {
  mocked.startAccountSignIn.mockRejectedValue({ response: { status: 409, data: { detail: "Google sign-in isn't set up yet." } } });
  const s = await signInGoogle();
  expect(await s.findByText("Google sign-in isn't set up yet.")).toBeTruthy();
});

it('a provider that is not set up says so and cannot be signed in to', async () => {
  mocked.listAccounts.mockResolvedValue([acct({ ready: false })]);
  const s = renderScreen();
  expect(await s.findByText('Not set up on this server yet')).toBeTruthy();
  expect(s.getByTestId('account-google-sign-in')).toBeDisabled();
});

it('signs out after confirming', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-microsoft-sign-out'));
  fireEvent.press(await s.findByTestId('account-sign-out-confirm'));
  await waitFor(() => expect(mocked.signOutAccount).toHaveBeenCalledWith('hh', 'microsoft'));
});

it('asks to sign in again when an add-on needs more', async () => {
  mocked.listAccounts.mockResolvedValue([acct({ signed_in: true, email: 'a@b.c', needs_more: true })]);
  const s = renderScreen();
  expect(await s.findByText('An add-on needs more: sign in again')).toBeTruthy();
  expect(s.getByText('Sign in again')).toBeTruthy();
});

it('keeps the redirect address under a folded Advanced', async () => {
  const s = renderScreen();
  await s.findByText('Not signed in');
  expect(s.queryByTestId('account-google-callback')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-accounts-toggle'));
  expect((await s.findByTestId('account-google-callback')).props.children).toBe(
    'http://10.0.0.5:7700/cc/api/v0/accounts/oauth/callback',
  );
});
