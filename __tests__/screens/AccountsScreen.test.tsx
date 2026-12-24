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
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(() => Promise.resolve({ type: 'success' })) }));
jest.mock('../../src/api/accountsApi', () => ({
  listAccounts: jest.fn(),
  startAccountSignIn: jest.fn(),
  signOutAccount: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;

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

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listAccounts.mockResolvedValue([
    acct({}),
    acct({ provider: 'microsoft', label: 'Microsoft', signed_in: true, email: 'sam@example.com', scopes: ['openid', 'Mail.Read'] }),
  ]);
  mocked.startAccountSignIn.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?state=x');
  mocked.signOutAccount.mockResolvedValue(undefined);
});

it('lists Google and Microsoft with who is signed in', async () => {
  const s = renderScreen();
  expect(await s.findByText('Signed in as sam@example.com')).toBeTruthy();
  expect(s.getByText('Not signed in')).toBeTruthy();
  expect(s.getByTestId('account-google-sign-in')).toBeTruthy();
  expect(s.getByTestId('account-microsoft-sign-out')).toBeTruthy();
});

it('signs in through the browser and reloads', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-google-sign-in'));
  await waitFor(() =>
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=x', 'jarvis://auth-complete'),
  );
  expect(mocked.startAccountSignIn).toHaveBeenCalledWith('hh', 'google');
  await waitFor(() => expect(mocked.listAccounts).toHaveBeenCalledTimes(2));
});

it('shows the server refusal when the provider is not set up', async () => {
  mocked.startAccountSignIn.mockRejectedValue({ response: { status: 409, data: { detail: "Google sign-in isn't set up yet." } } });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-google-sign-in'));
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
