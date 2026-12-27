import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import * as Clipboard from 'expo-clipboard';
import { Linking } from 'react-native';

import AccountsScreen from '../../src/screens/Settings/AccountsScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/accountsApi';
import { browsePackages } from '../../src/api/pantryApi';
import { getHouseholdSettings } from '../../src/api/householdSettingsApi';
import { activeStore, resetPantryStores } from '../../src/services/pantryStores';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }) }));
jest.mock('../../src/api/pantryApi', () => ({ browsePackages: jest.fn() }));
jest.mock('../../src/api/householdSettingsApi', () => ({
  ...jest.requireActual('../../src/api/householdSettingsApi'),
  getHouseholdSettings: jest.fn(),
}));
let mockRole = 'member';
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh', households: [{ id: 'hh', role: mockRole }] } }),
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('../../src/api/accountsApi', () => ({
  listAccounts: jest.fn(),
  startAccountSignIn: jest.fn(),
  signOutAccount: jest.fn(),
  setAccountHome: jest.fn(),
  getPendingAccount: jest.fn(),
  confirmAccount: jest.fn(),
  cancelAccount: jest.fn(),
  setAccountApp: jest.fn(),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
const mocked = api as jest.Mocked<typeof api>;
const browser = WebBrowser.openAuthSessionAsync as jest.Mock;
const browse = browsePackages as jest.Mock;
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
  mockRole = 'member';
  mocked.setAccountHome.mockResolvedValue(undefined);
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
  mocked.setAccountApp.mockResolvedValue(undefined);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  browse.mockResolvedValue({ commands: [], total: 0, page: 1, per_page: 20 });
  resetPantryStores();
  (getHouseholdSettings as jest.Mock).mockResolvedValue({});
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

it.each(['member', 'admin'])("%s: sees Google and Microsoft sign-in coming soon when they aren't ready, and no button", async (role) => {
  mockRole = role;
  mocked.listAccounts.mockResolvedValue([acct({ ready: false }), acct({ provider: 'microsoft', label: 'Microsoft', ready: false })]);
  const s = renderScreen();
  expect(await s.findByText('Google sign-in is coming soon')).toBeTruthy();
  expect(s.getByText('Microsoft sign-in is coming soon')).toBeTruthy();
  for (const p of ['google', 'microsoft']) {
    expect(s.queryByTestId(`account-${p}-sign-in`)).toBeNull();
    expect(s.queryByTestId(`account-${p}-set-up`)).toBeNull();
  }
  expect(s.queryByText(/client ID/i)).toBeNull();
});

it('a ready Google row says Continue with Google and starts the sign-in', async () => {
  mocked.listAccounts.mockResolvedValue([acct({}), acct({ provider: 'microsoft', label: 'Microsoft' })]);
  const s = renderScreen();
  expect(await s.findByText('Continue with Google')).toBeTruthy();
  expect(s.getByText('Continue with Microsoft')).toBeTruthy();
  fireEvent.press(s.getByTestId('account-google-sign-in'));
  await waitFor(() => expect(mocked.startAccountSignIn).toHaveBeenCalled());
  expect(mocked.startAccountSignIn.mock.calls[0][1]).toBe('google');
});

it("a member gets no 'Use your own app' under Advanced", async () => {
  mocked.listAccounts.mockResolvedValue([acct({ ready: false })]);
  const s = renderScreen();
  await s.findByText('Google sign-in is coming soon');
  fireEvent.press(s.getByTestId('advanced-accounts-toggle'));
  await s.findByTestId('account-google-callback');
  expect(s.queryByTestId('account-google-own-app')).toBeNull();
});

it('an admin uses their own Google app from Advanced: the console, the redirect URL to copy, then the secret before the ID', async () => {
  mockRole = 'admin';
  mocked.listAccounts.mockResolvedValue([acct({ ready: false })]);
  const order: string[] = [];
  mocked.setAccountApp.mockImplementation(async (_hh, p, field) => {
    order.push(`${p}.${field}`);
  });
  const s = renderScreen();
  expect(await s.findByText('Google sign-in is coming soon')).toBeTruthy();
  expect(s.queryByTestId('account-google-sign-in')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-accounts-toggle'));
  fireEvent.press(await s.findByText('Use your own Google app'));
  expect(await s.findByText('Set up Google sign-in')).toBeTruthy();
  fireEvent.press(s.getByTestId('account-setup-console'));
  expect(Linking.openURL).toHaveBeenCalledWith('https://console.cloud.google.com/apis/credentials');
  expect(s.getByTestId('account-setup-redirect').props.children).toBe('http://10.0.0.5:7700/cc/api/v0/accounts/oauth/callback');
  fireEvent.press(s.getByTestId('account-setup-copy'));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('http://10.0.0.5:7700/cc/api/v0/accounts/oauth/callback');
  expect(s.getByTestId('account-setup-save')).toBeDisabled();
  fireEvent.changeText(s.getByTestId('account-setup-id'), ' my-id ');
  expect(s.getByTestId('account-setup-save')).toBeDisabled();
  fireEvent.changeText(s.getByTestId('account-setup-secret'), 'my-secret');
  mocked.listAccounts.mockResolvedValue([acct({})]);
  fireEvent.press(s.getByTestId('account-setup-save'));
  await waitFor(() => expect(order).toEqual(['google.client_secret', 'google.client_id']));
  expect(mocked.setAccountApp).toHaveBeenCalledWith('hh', 'google', 'client_secret', 'my-secret');
  expect(mocked.setAccountApp).toHaveBeenCalledWith('hh', 'google', 'client_id', 'my-id');
  expect(await s.findByTestId('account-google-sign-in')).not.toBeDisabled();
  expect(s.queryByText('Set up Google sign-in')).toBeNull();
});

it('a Spotify set-up (public) asks for the client ID only', async () => {
  mockRole = 'admin';
  mocked.listAccounts.mockResolvedValue([spotify({ ready: false, public: true })]);
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-spotify-set-up'));
  fireEvent.press(await s.findByTestId('account-setup-console'));
  expect(Linking.openURL).toHaveBeenCalledWith('https://developer.spotify.com/dashboard');
  expect(s.queryByTestId('account-setup-secret')).toBeNull();
  fireEvent.changeText(s.getByTestId('account-setup-id'), 'spot-id');
  fireEvent.press(s.getByTestId('account-setup-save'));
  await waitFor(() => expect(mocked.setAccountApp).toHaveBeenCalledWith('hh', 'spotify', 'client_id', 'spot-id'));
  expect(mocked.setAccountApp).toHaveBeenCalledTimes(1);
});

it('a failed save says so and keeps the set-up open', async () => {
  mockRole = 'admin';
  mocked.listAccounts.mockResolvedValue([acct({ provider: 'microsoft', label: 'Microsoft', ready: false })]);
  mocked.setAccountApp.mockRejectedValue({ response: { status: 500, data: { detail: 'boom' } } });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('advanced-accounts-toggle'));
  fireEvent.press(await s.findByTestId('account-microsoft-own-app'));
  fireEvent.press(await s.findByTestId('account-setup-console'));
  expect(Linking.openURL).toHaveBeenCalledWith(
    'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  );
  fireEvent.changeText(s.getByTestId('account-setup-id'), 'id');
  fireEvent.changeText(s.getByTestId('account-setup-secret'), 'secret');
  fireEvent.press(s.getByTestId('account-setup-save'));
  expect(await s.findByTestId('account-setup-error')).toBeTruthy();
  expect(mocked.setAccountApp).toHaveBeenCalledTimes(1);
  expect(s.getByText('Set up Microsoft sign-in')).toBeTruthy();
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

const spotify = (over: Partial<api.Account>): api.Account =>
  acct({ provider: 'spotify', label: 'Spotify', home_account: true, callback_url: 'http://10.0.0.5:7700/cc/spotify/cb', ...over });
const LIMIT = /Spotify lets in only the people your home has added to its Spotify app, up to 25/;

it("tells a signed-out member about Spotify's 25-person limit, and no one else", async () => {
  mocked.listAccounts.mockResolvedValue([spotify({})]);
  const s = renderScreen();
  expect(await s.findByTestId('accounts-spotify-limit')).toBeTruthy();
  expect(s.getByText(LIMIT)).toBeTruthy();
  mocked.listAccounts.mockResolvedValue([spotify({ signed_in: true })]);
  await client.refetchQueries();
  await waitFor(() => expect(s.queryByTestId('accounts-spotify-limit')).toBeNull());
  mocked.listAccounts.mockResolvedValue([spotify({ ready: false })]);
  await client.refetchQueries();
  await s.findByText('Ask an admin to set up Spotify sign-in');
  expect(s.queryByTestId('accounts-spotify-limit')).toBeNull();
});

it("an admin makes their Spotify sign-in the home's, and stops", async () => {
  mockRole = 'admin';
  mocked.listAccounts.mockResolvedValue([spotify({ signed_in: true, email: 'sam@x.com' })]);
  const s = renderScreen();
  fireEvent.press(await s.findByText('Use for the home'));
  await waitFor(() => expect(mocked.setAccountHome).toHaveBeenCalledWith('hh', 'spotify', true));
  await waitFor(() => expect(mocked.listAccounts).toHaveBeenCalledTimes(2));

  mocked.listAccounts.mockResolvedValue([spotify({ signed_in: true, email: 'sam@x.com', home: true, home_set: true })]);
  await client.refetchQueries();
  expect(await s.findByText("Signed in as sam@x.com · the home's account")).toBeTruthy();
  expect(s.getByText('Stop using for the home')).toBeTruthy();
  fireEvent.press(s.getByTestId('account-spotify-home'));
  await waitFor(() => expect(mocked.setAccountHome).toHaveBeenCalledWith('hh', 'spotify', false));
});

it('shows the server detail when the home account cannot change', async () => {
  mockRole = 'admin';
  mocked.setAccountHome.mockRejectedValue({ response: { status: 409, data: { detail: 'Sign in with Spotify first' } } });
  mocked.listAccounts.mockResolvedValue([spotify({ signed_in: true })]);
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('account-spotify-home'));
  expect(await s.findByText('Sign in with Spotify first')).toBeTruthy();
});

it('a member, or an admin not signed in, gets no home button', async () => {
  mocked.listAccounts.mockResolvedValue([spotify({ signed_in: true })]);
  const s = renderScreen();
  await s.findByTestId('account-spotify-sign-out');
  expect(s.queryByTestId('account-spotify-home')).toBeNull();
  s.unmount();
  mockRole = 'admin';
  mocked.listAccounts.mockResolvedValue([spotify({}), acct({ signed_in: true })]);
  const t = renderScreen();
  await t.findByTestId('account-google-sign-out');
  expect(t.queryByTestId('account-spotify-home')).toBeNull();
  expect(t.queryByTestId('account-google-home')).toBeNull();
});

it("says speakers use the home's account for someone not signed in", async () => {
  mocked.listAccounts.mockResolvedValue([spotify({ home_set: true })]);
  const s = renderScreen();
  expect(await s.findByText("Not signed in · speakers use the home's account for you")).toBeTruthy();
});

it("explains Spotify's own app and its redirect URL under Advanced", async () => {
  mocked.listAccounts.mockResolvedValue([acct({}), spotify({})]);
  const s = renderScreen();
  await s.findByTestId('accounts-spotify-limit');
  expect(s.queryByTestId('accounts-spotify-advanced')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-accounts-toggle'));
  expect(await s.findByTestId('accounts-spotify-advanced')).toBeTruthy();
  expect(s.getByText(/Spotify needs your home's own app \(developer\.spotify\.com\)/)).toBeTruthy();
  expect(s.getByText(/add each person's Spotify email under its Users and Access, up to 25/)).toBeTruthy();
  expect(s.getAllByText('http://10.0.0.5:7700/cc/spotify/cb')).toHaveLength(1);
});

// Item 213 (the phone half of jarvis-server #212): a linked sign-in offers the add-ons that use it.
describe('the add-ons offer after linking', () => {
  const pkg = (command_name: string, display_name: string, provider: string) => ({
    command_name, display_name, description: `${display_name} for Jarvis`, sign_ins: [{ provider }],
  });
  const linkGoogle = async () => {
    const s = await signInGoogle();
    fireEvent.press(await s.findByTestId('account-link-confirm'));
    await waitFor(() => expect(mocked.confirmAccount).toHaveBeenCalled());
    return s;
  };
  beforeEach(() => {
    mockRole = 'admin';
    browse.mockResolvedValue({
      commands: [pkg('gmail', 'Gmail', 'google'), pkg('gcal', 'Google Calendar', 'google'), pkg('outlook', 'Outlook', 'microsoft')],
      total: 3, page: 1, per_page: 20,
    });
    // Once linked, Google is signed in and Gmail already uses it.
    mocked.listAccounts.mockImplementation(async () => [
      mocked.confirmAccount.mock.calls.length
        ? acct({ signed_in: true, email: 'sam@gmail.com', package_scopes: [{ scope: 'gmail.modify', package: 'gmail' }] })
        : acct({}),
    ]);
  });

  it("lists only that provider's add-ons: On for an installed one, Install opens the store's page", async () => {
    const s = await linkGoogle();
    expect(await s.findByText('Use your Google account with:')).toBeTruthy();
    expect(browse).toHaveBeenCalledWith({ provider: 'google' });
    expect(s.getByText('Google Calendar')).toBeTruthy();
    expect(s.queryByText('Outlook')).toBeNull(); // a store that ignores ?provider= is filtered here
    expect(s.getByTestId('account-offer-gmail-on')).toBeTruthy();
    expect(s.queryByTestId('account-offer-gmail-install')).toBeNull();
    fireEvent.press(s.getByTestId('account-offer-gcal-install'));
    expect(mockNavigate).toHaveBeenCalledWith('Main', {
      screen: 'StoreTab', params: { screen: 'StoreDetail', params: { commandName: 'gcal' } },
    });
  });

  // Item 219: on a fresh launch the Pantry tab never ran, so the household's store list was empty
  // and the offer asked the fallback Pantry, which has none of the household's add-ons.
  it("asks the household's own Pantry store, even before the Pantry tab was opened", async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValue({
      'pantry.stores': [{ id: 'p', name: 'Pantry', url: 'http://pantry.test' }],
    });
    let askedUrl: string | undefined;
    browse.mockImplementation(async () => {
      askedUrl = activeStore()?.url;
      return { commands: [pkg('gcal', 'Google Calendar', 'google')], total: 1, page: 1, per_page: 20 };
    });
    const s = await linkGoogle();
    expect(await s.findByTestId('account-offer')).toBeTruthy();
    expect(getHouseholdSettings).toHaveBeenCalledWith('hh');
    expect(askedUrl).toBe('http://pantry.test');
  });

  it('shows a member the add-ons too, asking an admin to install them', async () => {
    mockRole = 'member';
    const s = await linkGoogle();
    expect(await s.findByText('Use your Google account with:')).toBeTruthy();
    expect(s.queryByTestId('account-offer-gcal-install')).toBeNull();
    expect(s.getByTestId('account-offer-gcal-ask')).toBeTruthy();
    expect(s.getByTestId('account-offer-gmail-on')).toBeTruthy();
  });

  it('Not now hides the offer', async () => {
    const s = await linkGoogle();
    fireEvent.press(await s.findByTestId('account-offer-not-now'));
    await waitFor(() => expect(s.queryByText('Use your Google account with:')).toBeNull());
  });

  it('shows nothing when no add-on uses the sign-in', async () => {
    browse.mockResolvedValue({ commands: [pkg('outlook', 'Outlook', 'microsoft')], total: 1, page: 1, per_page: 20 });
    const s = await linkGoogle();
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(s.queryByTestId('account-offer')).toBeNull();
  });

  it("shows nothing, and no error, when the store can't be read", async () => {
    browse.mockRejectedValue(new Error('offline'));
    const s = await linkGoogle();
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(s.queryByTestId('account-offer')).toBeNull();
    expect(s.queryByTestId('accounts-error')).toBeNull();
  });

  it('Cancel offers nothing', async () => {
    const s = await signInGoogle();
    fireEvent.press(await s.findByTestId('account-link-cancel'));
    await waitFor(() => expect(mocked.cancelAccount).toHaveBeenCalled());
    expect(browse).not.toHaveBeenCalled();
    expect(s.queryByTestId('account-offer')).toBeNull();
  });

  it('a link that fails offers nothing', async () => {
    mocked.confirmAccount.mockRejectedValue(EXPIRED);
    const s = await linkGoogle();
    await s.findByTestId('accounts-error');
    expect(browse).not.toHaveBeenCalled();
    expect(s.queryByTestId('account-offer')).toBeNull();
  });
});
