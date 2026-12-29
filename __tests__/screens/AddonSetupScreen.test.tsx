import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import AddonSetupScreen from '../../src/screens/Addons/AddonSetupScreen';
import { lightTheme } from '../../src/theme';
import * as setupApi from '../../src/api/addonSetupApi';
import * as accountsApi from '../../src/api/accountsApi';
import { getNode } from '../../src/api/nodeApi';
import { NodeKeyChangedError, trustNodeKey } from '../../src/services/nodeKeyPin';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => ({ params: { nodeId: 'pc1', pkg: 'email' } }),
}));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { user: { id: 7 }, activeHouseholdId: 'hh', households: [{ id: 'hh', role: 'member' }] } }),
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('../../src/api/nodeApi', () => ({ getNode: jest.fn() }));
jest.mock('../../src/api/addonSetupApi', () => ({ getAddonSetup: jest.fn(), checkAddon: jest.fn(), saveAddonValues: jest.fn() }));
jest.mock('../../src/api/accountsApi', () => ({
  ...jest.requireActual('../../src/api/accountsApi'),
  listAccounts: jest.fn(),
  startAccountSignIn: jest.fn(),
  signOutAccount: jest.fn(),
}));
jest.mock('../../src/services/nodeKeyPin', () => ({ ...jest.requireActual('../../src/services/nodeKeyPin'), trustNodeKey: jest.fn() }));

const api = setupApi as jest.Mocked<typeof setupApi>;
const accounts = accountsApi as jest.Mocked<typeof accountsApi>;

const node = {
  node_id: 'pc1', name: 'Study PC', node_kind: 'desktop', room: null, household_id: 'hh', online: true, connected: true,
  public_key: 'B6N8vBQgk8i3VdwbEOhstCY3StFqqFPtC9/AsrhtHHw=', key_fingerprint: 'apple banana cherry delta',
};
const field = (over: Partial<setupApi.SetupField>): setupApi.SetupField => ({
  key: 'K', scope: 'user', description: '', value_type: 'str', required: false, is_sensitive: false, is_set: false, ...over,
});
const setup: setupApi.AddonSetupOk = {
  ok: true, name: 'email', title: 'Email', example: 'what’s new in my inbox?',
  sign_ins: [{ provider: 'google', setting: { key: 'EMAIL_PROVIDER', value: 'gmail' } }],
  fields: [
    field({ key: 'EMAIL_PROVIDER', friendly_name: 'Provider', enum_values: ['gmail', 'imap'], value: 'imap', required: true }),
    field({ key: 'IMAP_PASSWORD', friendly_name: 'App password', is_sensitive: true, is_set: true, description: 'From your provider', show_when: { EMAIL_PROVIDER: ['imap'] } }),
    field({ key: 'IMAP_HOST', friendly_name: 'IMAP host', value: 'imap.x.com', show_when: { EMAIL_PROVIDER: ['imap'] } }),
  ],
};

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><AddonSetupScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  (getNode as jest.Mock).mockResolvedValue(node);
  api.getAddonSetup.mockResolvedValue(setup);
  api.saveAddonValues.mockResolvedValue('req-1');
  api.checkAddon.mockResolvedValue({ ok: true, state: 'ready' });
  accounts.listAccounts.mockResolvedValue([
    { provider: 'google', label: 'Google', ready: true, signed_in: false, email: '', scopes: [], needs_more: false, callback_url: '' },
  ]);
});

it("shows the web page's three parts, words and the node's key", async () => {
  const s = renderScreen();
  expect(await s.findByText('Set up Email. Jarvis keeps these on Study PC only.')).toBeTruthy();
  expect(s.getByTestId('addon-sign-in')).toBeTruthy();
  expect(await s.findByText('Connect Gmail')).toBeTruthy();
  expect(s.getByText('Google asks you to approve. Jarvis never sees your Google password.')).toBeTruthy();
  expect(s.getByTestId('addon-passwords')).toBeTruthy();
  expect(s.getAllByText('App password (Set)').length).toBeGreaterThan(0); // paper renders an outlined label twice
  expect(s.getByText('From your provider. Only for you.')).toBeTruthy();
  expect(s.getByTestId('addon-choices')).toBeTruthy();
  expect(s.getByText('Another provider (IMAP)')).toBeTruthy();
  expect(s.getByTestId('addon-status')).toHaveTextContent('Only Study PC can open what you save. Its key: apple banana cherry delta.');
});

it('Save seals only what changed, checks with its request id, and says ready only after the check', async () => {
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('addon-input-IMAP_PASSWORD'), 'new-pass');
  fireEvent.changeText(s.getByTestId('addon-input-IMAP_HOST'), 'imap.y.com');
  fireEvent.press(s.getByTestId('addon-save'));
  await waitFor(() => expect(api.checkAddon).toHaveBeenCalledWith('pc1', 'email', 'req-1'));
  expect(api.saveAddonValues).toHaveBeenCalledWith(
    { nodeId: 'pc1', publicKey: node.public_key, fingerprint: 'apple banana cherry delta' }, 'email', 7,
    { IMAP_PASSWORD: 'new-pass', IMAP_HOST: 'imap.y.com' },
  );
  expect(await s.findByText('Email is ready.')).toBeTruthy();
  expect(s.getByText('Try: “what’s new in my inbox?”.')).toBeTruthy();
});

it("a failed check says so in the add-on's words, and Check again checks without saving", async () => {
  api.checkAddon.mockResolvedValue({ ok: true, state: 'failed', message: 'The password was refused.' });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('addon-save'));
  expect(await s.findByText('Email isn’t working yet.')).toBeTruthy();
  expect(s.getByText('The password was refused.')).toBeTruthy();
  expect(api.saveAddonValues).not.toHaveBeenCalled();
  fireEvent.press(s.getByTestId('addon-check-again'));
  await waitFor(() => expect(api.checkAddon).toHaveBeenCalledTimes(2));
});

it('an add-on that cannot be checked says Saved, never ready', async () => {
  api.checkAddon.mockResolvedValue({ ok: true, state: 'unchecked' });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('addon-save'));
  expect(await s.findByText('Jarvis can’t check Email by itself. Ask it for something to see that it works.')).toBeTruthy();
  expect(s.queryByText('Email is ready.')).toBeNull();
});

it("a changed node key saves nothing, shows both fingerprints, and can be trusted", async () => {
  api.saveAddonValues.mockRejectedValue(
    new NodeKeyChangedError('pc1', { public_key: 'old', fingerprint: 'old words here now' }, { public_key: node.public_key, fingerprint: 'apple banana cherry delta' }),
  );
  (trustNodeKey as jest.Mock).mockResolvedValue(undefined);
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('addon-input-IMAP_PASSWORD'), 'x');
  fireEvent.press(s.getByTestId('addon-save'));
  expect(await s.findByText('Study PC\'s key changed')).toBeTruthy();
  expect(s.getByTestId('addon-key-was')).toHaveTextContent('Its key was: old words here now');
  expect(s.getByTestId('addon-key-now')).toHaveTextContent('Its key is now: apple banana cherry delta');
  expect(api.checkAddon).not.toHaveBeenCalled();
  fireEvent.press(s.getByTestId('addon-key-trust'));
  await waitFor(() => expect(trustNodeKey).toHaveBeenCalledWith('pc1', { public_key: node.public_key, fingerprint: 'apple banana cherry delta' }));
  await waitFor(() => expect(s.queryByTestId('addon-key-changed')).toBeNull());
});

it('a required field left empty is not saved', async () => {
  api.getAddonSetup.mockResolvedValue({ ...setup, sign_ins: [], fields: [field({ key: 'CITY', friendly_name: 'City', required: true })] });
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('addon-save'));
  expect(await s.findByText('This is needed.')).toBeTruthy();
  expect(api.saveAddonValues).not.toHaveBeenCalled();
});

it('waits for an offline computer before asking it anything', async () => {
  (getNode as jest.Mock).mockResolvedValue({ ...node, connected: false });
  const s = renderScreen();
  expect(await s.findByText('Waiting for Study PC to come online')).toBeTruthy();
  expect(api.getAddonSetup).not.toHaveBeenCalled();
  expect(s.queryByTestId('addon-save')).toBeNull();
});

it('a computer with no key yet says to update Jarvis on it', async () => {
  (getNode as jest.Mock).mockResolvedValue({ ...node, public_key: null, key_fingerprint: null });
  const s = renderScreen();
  fireEvent.changeText(await s.findByTestId('addon-input-IMAP_PASSWORD'), 'x');
  fireEvent.press(s.getByTestId('addon-save'));
  expect(await s.findByText('Study PC can’t take settings from here yet. Update Jarvis on it, then try again.')).toBeTruthy();
  expect(api.saveAddonValues).not.toHaveBeenCalled();
});
