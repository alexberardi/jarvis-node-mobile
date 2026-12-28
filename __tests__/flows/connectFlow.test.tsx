// "Connect your inbox and calendar" (simple setup 3d, Connect 1–4): the four real screens on a real
// native stack, with the real credentials hook and push building; only the HTTP and native leaves
// are mocked.
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { Linking } from 'react-native';
import { PaperProvider, Text } from 'react-native-paper';

import * as accountsApi from '../../src/api/accountsApi';
import { listNodes } from '../../src/api/nodeApi';
import {
  ConnectAccountScreen, ConnectAppleScreen, ConnectOtherScreen, ConnectPickScreen,
} from '../../src/screens/Connect/ConnectScreens';
import { encryptAndPushConfig } from '../../src/services/configPushService';
import { hasK2 } from '../../src/services/k2Service';
import { fetchSettingsSnapshot } from '../../src/services/settingsSnapshotFetch';
import { lightTheme } from '../../src/theme';

jest.mock('../../src/api/accountsApi', () => ({
  listAccounts: jest.fn(),
  lookupMailSettings: jest.fn(),
  startAccountSignIn: jest.fn(),
  getPendingAccount: jest.fn(),
  confirmAccount: jest.fn(),
  cancelAccount: jest.fn(),
}));
jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn() }));
jest.mock('../../src/services/k2Service', () => ({ hasK2: jest.fn() }));
jest.mock('../../src/services/settingsSnapshotFetch', () => ({ fetchSettingsSnapshot: jest.fn() }));
jest.mock('../../src/services/configPushService', () => ({ encryptAndPushConfig: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
let mockSuper = false;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok', households: [{ id: 'hh', role: 'member' }], user: { id: 7, is_superuser: mockSuper } } }),
}));

const api = accountsApi as jest.Mocked<typeof accountsApi>;
const push = encryptAndPushConfig as jest.Mock;

const acct = (over: Partial<accountsApi.Account>): accountsApi.Account => ({
  provider: 'google', label: 'Google', ready: true, signed_in: false, email: '', scopes: [], needs_more: false,
  callback_url: '', ...over,
});
const secret = (key: string, scope = 'integration') => ({ key, scope, required: true, is_sensitive: true, is_set: false });
// The Email add-on on n1 (its account is personal), the Calendar add-on on n2.
const EMAIL = ['EMAIL_PROVIDER', 'IMAP_HOST', 'IMAP_PORT', 'IMAP_USE_SSL', 'SMTP_HOST', 'SMTP_PORT'].map((k) => secret(k))
  .concat(['IMAP_USERNAME', 'IMAP_PASSWORD'].map((k) => secret(k, 'user')));
const CALENDAR = ['CALENDAR_TYPE', 'CALENDAR_USERNAME', 'CALENDAR_PASSWORD'].map((k) => secret(k, 'user'));
const snap = (name: string, secrets: object[]) => ({ commands: [{ command_name: `read_${name}`, associated_service: name, secrets }] });
const FASTMAIL: accountsApi.MailSettings = {
  domain: 'fastmail.com', found: true, provider: '', provider_name: 'Fastmail', imap_host: 'imap.fastmail.com', imap_port: 993,
  imap_security: 'ssl', smtp_host: 'smtp.fastmail.com', smtp_port: 465, smtp_security: 'ssl', needs_app_password: true,
  help_url: 'https://www.fastmail.help/hc/en-us/articles/360058752854',
};

const Stack = createNativeStackNavigator<any>();
const stub = (name: string) => ({ route }: any) => <Text testID={`at-${name}`}>{JSON.stringify(route.params ?? null)}</Text>;
const stubs = ['Main', 'Accounts'];

let client: QueryClient;
const open = (name = 'ConnectPick', params?: object) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperProvider theme={lightTheme}>
        <NavigationContainer initialState={{ index: 1, routes: [{ name: 'Main' }, { name, params }] }}>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            {stubs.map((s) => <Stack.Screen key={s} name={s} component={stub(s)} />)}
            <Stack.Screen name="ConnectPick" component={ConnectPickScreen as any} />
            <Stack.Screen name="ConnectAccount" component={ConnectAccountScreen as any} />
            <Stack.Screen name="ConnectApple" component={ConnectAppleScreen as any} />
            <Stack.Screen name="ConnectOther" component={ConnectOtherScreen as any} />
          </Stack.Navigator>
        </NavigationContainer>
      </PaperProvider>
    </QueryClientProvider>,
  );
};
const press = async (id: string) => {
  const el = await screen.findByTestId(id);
  await act(async () => { fireEvent.press(el); });
};
const ready = (id: string) => waitFor(() => expect(screen.getByTestId(id)).toBeEnabled());
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
const pushed = () => push.mock.calls.map(([node, , values]) => [node, values]);

beforeEach(() => {
  jest.clearAllMocks();
  mockSuper = false;
  api.listAccounts.mockResolvedValue([
    acct({ signed_in: true, email: 'sam@gmail.com', package_scopes: [{ scope: 'gmail.modify', package: 'gmail' }] }),
    acct({ provider: 'microsoft', label: 'Microsoft' }),
  ]);
  api.lookupMailSettings.mockResolvedValue(FASTMAIL);
  api.startAccountSignIn.mockResolvedValue('https://login.microsoftonline.com/x');
  api.getPendingAccount.mockResolvedValue({ provider: 'microsoft', label: 'Microsoft', email: 'sam@outlook.com', user: 'Sam', household: 'Home' });
  api.confirmAccount.mockResolvedValue(undefined);
  (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'success', url: 'jarvis://auth-complete?provider=microsoft&confirm=c1' });
  (listNodes as jest.Mock).mockResolvedValue([{ node_id: 'n1', room: 'Kitchen' }, { node_id: 'n2', room: 'Office' }]);
  (hasK2 as jest.Mock).mockResolvedValue(true);
  (fetchSettingsSnapshot as jest.Mock).mockImplementation(async (id: string) => (id === 'n1' ? snap('email', EMAIL) : snap('calendar', CALENDAR)));
  push.mockResolvedValue(undefined);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => client?.clear());

it('ConnectPick lists where an inbox can be, and says which account is connected', async () => {
  open();
  expect(await screen.findByText('Connected as sam@gmail.com')).toBeTruthy();
  expect(screen.getByText('Connect your inbox and calendar')).toBeTruthy();
  for (const t of ['Google', 'Apple iCloud', 'Microsoft', 'Something else']) expect(screen.getByText(t)).toBeTruthy();
  expect(screen.getByText('Outlook, Hotmail and Microsoft 365')).toBeTruthy();
  expect(screen.queryByText(/Gmail and Google Calendar|One sign-in connects your inbox/)).toBeNull();
  expect(screen.getByText(/Google connects your calendar; Gmail connects through the Email add-on/)).toBeTruthy();
  await press('connect-pick-apple');
  expect(await screen.findByText('Connect iCloud')).toBeTruthy();
});

it('ConnectPick: Google is the calendar only, not Gmail', async () => {
  api.listAccounts.mockResolvedValue([]);
  open();
  expect(await screen.findByText('Google Calendar')).toBeTruthy();
  expect(screen.queryByText(/Gmail and/)).toBeNull();
});

it('Microsoft signs in through the shared sign-in and links it after asking', async () => {
  open();
  await press('connect-pick-microsoft');
  expect(await screen.findByText('Connect Microsoft')).toBeTruthy();
  await press('connect-account-sign-in');
  expect(api.startAccountSignIn).toHaveBeenCalledWith('hh', 'microsoft');
  expect(await screen.findByText('Link sam@outlook.com to Sam in Home?')).toBeTruthy();
  expect(api.confirmAccount).not.toHaveBeenCalled();
  await press('account-link-confirm');
  expect(api.confirmAccount).toHaveBeenCalledWith('hh', 'c1');
});

it('a connected Google account says so; without the add-ons it points to them', async () => {
  open('ConnectAccount', { provider: 'google' });
  expect(await screen.findByText('Google is connected')).toBeTruthy();
  expect(screen.getByText(/Jarvis can now help with your calendar\./)).toBeTruthy();
  expect(screen.queryByText('Email')).toBeNull();
  expect(screen.getByText('These come from the Calendar add-on.')).toBeTruthy();
  expect(screen.getByText('Gmail connects separately through the Email add-on.')).toBeTruthy();
  api.listAccounts.mockResolvedValue([acct({ signed_in: true, email: 'sam@gmail.com', package_scopes: [] })]);
  await act(async () => { await client.invalidateQueries(); });
  await press('connect-account-addons');
  expect(JSON.parse((await screen.findByTestId('at-Main')).props.children)).toEqual({ screen: 'StoreTab', params: { screen: 'StoreBrowse', params: { q: 'email' } } });
});

it('a connected Microsoft account helps with email and calendar', async () => {
  api.listAccounts.mockResolvedValue([acct({ provider: 'microsoft', label: 'Microsoft', signed_in: true, email: 'sam@outlook.com', package_scopes: [{ scope: 'Mail.Read', package: 'email' }] })]);
  open('ConnectAccount', { provider: 'microsoft' });
  expect(await screen.findByText('Microsoft is connected')).toBeTruthy();
  expect(screen.getByText(/Jarvis can now help with your email and calendar/)).toBeTruthy();
  expect(screen.getByText('Email')).toBeTruthy();
  expect(screen.getByText('These come from the Email and Calendar add-ons.')).toBeTruthy();
  expect(screen.queryByText(/Gmail connects/)).toBeNull();
});

it('a sign-in that is not set up asks whoever set up Jarvis (a member) or opens Accounts (the owner)', async () => {
  api.listAccounts.mockResolvedValue([acct({ provider: 'microsoft', label: 'Microsoft', ready: false })]);
  open('ConnectAccount', { provider: 'microsoft' });
  expect(await screen.findByText(/Ask whoever set up Jarvis/)).toBeTruthy();
  expect(screen.queryByTestId('connect-account-sign-in')).toBeNull();
  client.clear();
  mockSuper = true;
  open('ConnectAccount', { provider: 'microsoft' });
  await press('connect-account-not-ready-fix');
  expect(await screen.findByTestId('at-Accounts')).toBeTruthy();
});

it('Apple: the steps, Apple’s page, then the app password goes to the Email and Calendar add-ons', async () => {
  open('ConnectApple');
  expect(screen.getByText('Choose “App-Specific Passwords”, then “+”, and name it Jarvis.')).toBeTruthy();
  await press('connect-apple-open');
  expect(Linking.openURL).toHaveBeenCalledWith('https://account.apple.com/account/manage');
  type('connect-apple-email', ' sam@icloud.com ');
  type('connect-apple-password', 'abcd-efgh-ijkl-mnop');
  await ready('connect-apple-save');
  await press('connect-apple-save');
  expect(await screen.findByText('Your inbox and calendar is connected')).toBeTruthy();
  expect(pushed()).toEqual([
    ['n1', { EMAIL_PROVIDER: 'imap', IMAP_HOST: 'imap.mail.me.com', IMAP_PORT: '993', IMAP_USE_SSL: 'true', SMTP_HOST: 'smtp.mail.me.com', SMTP_PORT: '587' }],
    ['n1', { IMAP_USERNAME: 'sam@icloud.com', IMAP_PASSWORD: 'abcd-efgh-ijkl-mnop', __user_id__: '7' }],
    ['n2', { CALENDAR_TYPE: 'icloud', CALENDAR_USERNAME: 'sam@icloud.com', CALENDAR_PASSWORD: 'abcd-efgh-ijkl-mnop', __user_id__: '7' }],
  ]);
  await press('connect-done');
  expect(await screen.findByTestId('at-Main')).toBeTruthy();
});

it('Apple without the add-ons says which to get, and cannot save', async () => {
  (fetchSettingsSnapshot as jest.Mock).mockResolvedValue({ commands: [] });
  open('ConnectApple');
  expect(await screen.findByText('Jarvis needs the Email and Calendar add-ons for this.')).toBeTruthy();
  type('connect-apple-email', 'sam@icloud.com');
  type('connect-apple-password', 'pw');
  expect(screen.getByTestId('connect-apple-save')).toBeDisabled();
});

it('a phone without the nodes’ keys says so instead of saving nowhere', async () => {
  (hasK2 as jest.Mock).mockResolvedValue(false);
  open('ConnectApple');
  expect(await screen.findByText('This phone can’t reach the add-ons on Kitchen and Office yet: it needs their key.')).toBeTruthy();
});

it('Other: an address finds its servers, says it needs an app password, and saves with the servers from Advanced', async () => {
  open('ConnectOther');
  expect(screen.getByText(/sends only the part after the @ to Mozilla’s public list/)).toBeTruthy();
  type('connect-other-email', 'sam@fastmail.com ');
  await press('connect-other-find');
  expect(api.lookupMailSettings).toHaveBeenCalledWith('hh', 'sam@fastmail.com');
  expect(await screen.findByText('Found Fastmail’s settings')).toBeTruthy();
  expect(screen.getByText('Fastmail needs an app password.')).toBeTruthy();
  await press('connect-other-help');
  expect(Linking.openURL).toHaveBeenCalledWith(FASTMAIL.help_url);
  // Servers stay folded until Advanced is opened.
  expect(screen.queryByTestId('connect-other-imapHost')).toBeNull();
  await press('connect-other-advanced');
  expect(screen.getByTestId('connect-other-imapHost').props.value).toBe('imap.fastmail.com');
  type('connect-other-smtpPort', '587');
  type('connect-other-password', 'app-pw');
  await ready('connect-other-save');
  await press('connect-other-save');
  expect(await screen.findByText('Your inbox is connected')).toBeTruthy();
  expect(pushed()).toEqual([
    ['n1', { EMAIL_PROVIDER: 'imap', IMAP_HOST: 'imap.fastmail.com', IMAP_PORT: '993', IMAP_USE_SSL: 'true', SMTP_HOST: 'smtp.fastmail.com', SMTP_PORT: '587' }],
    ['n1', { IMAP_USERNAME: 'sam@fastmail.com', IMAP_PASSWORD: 'app-pw', __user_id__: '7' }],
  ]);
});

it('Other: an address it cannot find opens Advanced to type the servers in', async () => {
  api.lookupMailSettings.mockResolvedValue({ ...FASTMAIL, domain: 'example.org', found: false, provider_name: '', imap_host: '', smtp_host: '', needs_app_password: false });
  open('ConnectOther');
  type('connect-other-email', 'sam@example.org');
  await press('connect-other-find');
  expect(await screen.findByText('Jarvis couldn’t find the settings for example.org')).toBeTruthy();
  type('connect-other-password', 'pw');
  expect(screen.getByTestId('connect-other-save')).toBeDisabled();
  type('connect-other-imapHost', 'mail.example.org');
  type('connect-other-smtpHost', 'mail.example.org');
  await ready('connect-other-save');
});

it('Other: a Google address points to the Email add-on, and Google only for the calendar', async () => {
  api.lookupMailSettings.mockResolvedValue({ ...FASTMAIL, domain: 'gmail.com', provider: 'google', provider_name: 'Google' });
  open('ConnectOther');
  type('connect-other-email', 'sam@gmail.com');
  await press('connect-other-find');
  expect(await screen.findByText('That’s a Google address')).toBeTruthy();
  expect(screen.queryByTestId('connect-other-password')).toBeNull();
  expect(screen.getByText(/Gmail connects through the Email add-on/)).toBeTruthy();
  expect(screen.queryByText(/one sign-in|Use Google instead/)).toBeNull();
  await press('connect-other-email-addon');
  expect(JSON.parse((await screen.findByTestId('at-Main')).props.children)).toEqual({ screen: 'StoreTab', params: { screen: 'StoreBrowse', params: { q: 'email' } } });
});

it('Other: Connect Google Calendar opens Connect Google', async () => {
  api.lookupMailSettings.mockResolvedValue({ ...FASTMAIL, domain: 'gmail.com', provider: 'google', provider_name: 'Google' });
  open('ConnectOther');
  type('connect-other-email', 'sam@gmail.com');
  await press('connect-other-find');
  expect(await screen.findByText('Connect Google Calendar')).toBeTruthy();
  await press('connect-other-use-provider');
  expect(await screen.findByText('Connect Google')).toBeTruthy();
});
