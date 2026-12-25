import apiClient from '../../src/api/apiClient';
import {
  cancelAccount, confirmAccount, getPendingAccount, listAccounts, lookupMailSettings, setAccountHome, signOutAccount, startAccountSignIn,
} from '../../src/api/accountsApi';

// Shared sign-ins (jarvis-server N1): `app: true` makes jarvisd's callback end on
// jarvis://auth-complete?confirm=<id>, which closes the in-app browser; nothing is stored until
// the member links the pending sign-in.

jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

jest.mock('../../src/config/serviceConfig', () => ({
  ...jest.requireActual('../../src/config/serviceConfig'),
  getCommandCenterUrl: jest.fn().mockReturnValue('http://192.168.1.10:8002'),
}));

const BASE = 'http://192.168.1.10:8002/api/v0/mobile/household/hh%2F1/accounts';

beforeEach(() => jest.clearAllMocks());

it('starts a sign-in for the app and returns the page to open', async () => {
  (apiClient.post as jest.Mock).mockResolvedValue({ data: { authorize_url: 'https://accounts.google.com/x' } });
  await expect(startAccountSignIn('hh/1', 'goo gle')).resolves.toBe('https://accounts.google.com/x');
  expect(apiClient.post).toHaveBeenCalledWith(`${BASE}/goo%20gle/sign-in`, { app: true });
});

it('lists the sign-ins, empty when the server sends none', async () => {
  (apiClient.get as jest.Mock).mockResolvedValue({ data: {} });
  await expect(listAccounts('hh/1')).resolves.toEqual([]);
  expect(apiClient.get).toHaveBeenCalledWith(BASE);
});

it('signs out of the provider', async () => {
  (apiClient.delete as jest.Mock).mockResolvedValue({});
  await signOutAccount('hh/1', 'microsoft');
  expect(apiClient.delete).toHaveBeenCalledWith(`${BASE}/microsoft`);
});

it('loads, confirms and cancels a pending sign-in, the id URL-encoded', async () => {
  const pending = { provider: 'google', label: 'Google', email: 'sam@example.com', user: 'Sam', household: 'Home' };
  (apiClient.get as jest.Mock).mockResolvedValue({ data: pending });
  (apiClient.post as jest.Mock).mockResolvedValue({});
  (apiClient.delete as jest.Mock).mockResolvedValue({});
  await expect(getPendingAccount('hh/1', 'a b/c')).resolves.toEqual(pending);
  expect(apiClient.get).toHaveBeenCalledWith(`${BASE}/pending/a%20b%2Fc`);
  await confirmAccount('hh/1', 'a b/c');
  expect(apiClient.post).toHaveBeenCalledWith(`${BASE}/pending/a%20b%2Fc/confirm`);
  await cancelAccount('hh/1', 'a b/c');
  expect(apiClient.delete).toHaveBeenCalledWith(`${BASE}/pending/a%20b%2Fc`);
});

it("makes the sign-in the home's with PUT, and stops with DELETE", async () => {
  (apiClient.put as jest.Mock).mockResolvedValue({});
  (apiClient.delete as jest.Mock).mockResolvedValue({});
  await setAccountHome('hh/1', 'spotify', true);
  expect(apiClient.put).toHaveBeenCalledWith(`${BASE}/spotify/home`);
  await setAccountHome('hh/1', 'spotify', false);
  expect(apiClient.delete).toHaveBeenCalledWith(`${BASE}/spotify/home`);
});

it('looks up an address\'s mail settings (N9)', async () => {
  const found = { domain: 'fastmail.com', found: true, provider: '' };
  (apiClient.get as jest.Mock).mockResolvedValue({ data: found });
  await expect(lookupMailSettings('hh/1', 'sam@fastmail.com')).resolves.toBe(found);
  expect(apiClient.get).toHaveBeenCalledWith('http://192.168.1.10:8002/api/v0/mobile/household/hh%2F1/mail-settings', {
    params: { address: 'sam@fastmail.com' },
  });
});
