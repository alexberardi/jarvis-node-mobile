import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { AuthProvider, useAuth } from '../../src/auth/AuthContext';
import authApi from '../../src/api/authApi';
import { deleteAccount as deleteAccountApi } from '../../src/api/accountApi';

// Mock authApi
jest.mock('../../src/api/authApi', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
    get: jest.fn(),
    delete: jest.fn(),
    defaults: { baseURL: '' },
  },
}));

// Mock accountApi — deleteAccount is exercised directly via useAuth().deleteAccount
jest.mock('../../src/api/accountApi', () => ({
  __esModule: true,
  deleteAccount: jest.fn(),
}));

// AuthProvider depends on ConfigContext for `rediscover`. Mock it so we don't
// need to spin up the real network-discovery flow in tests.
jest.mock('../../src/contexts/ConfigContext', () => ({
  useConfig: () => ({
    config: {
      configServiceUrl: 'http://localhost:7700',
      authBaseUrl: 'http://localhost:7701',
      commandCenterUrl: 'http://localhost:7703',
    },
    isUsingCloud: false,
    fallbackMessage: null,
    manualUrl: null,
    rediscover: jest.fn().mockResolvedValue(undefined),
    setManualUrl: jest.fn().mockResolvedValue(undefined),
  }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
};

// Tokens live in the OS keychain (SecureStore). Make getItemAsync return the
// given access/refresh for the keychain keys tokenStorage uses.
const setSecureTokens = (
  access = 'access-token',
  refresh = 'refresh-token',
): void => {
  (SecureStore.getItemAsync as jest.Mock).mockImplementation((key: string) =>
    Promise.resolve(
      key === 'jarvis_access_token'
        ? access
        : key === 'jarvis_refresh_token'
          ? refresh
          : null,
    ),
  );
};

const SESSION_SERVER = '@jarvis/session_server';

describe('AuthContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: keychain empty (unauthenticated). User blob + active household
    // stay in AsyncStorage and bootstrap reads them via multiGet([USER, HH]).
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
      ['@jarvis/user', null],
      ['@jarvis/active_household_id', null],
    ]);
    // Biometric defaults: not capable, opt-in flag unset. clearAllMocks leaves
    // implementations in place, so reset these explicitly each test.
    (SecureStore.canUseBiometricAuthentication as jest.Mock).mockReturnValue(false);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  });

  describe('useAuth', () => {
    it('should throw when used outside AuthProvider', () => {
      // Suppress console.error for expected error
      const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => {
        renderHook(() => useAuth());
      }).toThrow('useAuth must be used within AuthProvider');

      spy.mockRestore();
    });
  });

  describe('initial state', () => {
    it('should start with loading true and unauthenticated', async () => {
      const { result } = renderHook(() => useAuth(), { wrapper });

      // Initially loading
      expect(result.current.state.isLoading).toBe(true);

      // After bootstrap, loading should complete
      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.user).toBeNull();
      expect(result.current.state.accessToken).toBeNull();
    });
  });

  describe('bootstrapAuth', () => {
    it('should restore auth state from storage', async () => {
      const storedUser = { id: 1, email: 'test@example.com', username: 'testuser' };

      setSecureTokens('stored-access-token', 'stored-refresh-token');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify(storedUser)],
        ['@jarvis/active_household_id', 'household-1'],
      ]);

      // Mock fetchHouseholds
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.user).toEqual(storedUser);
      expect(result.current.state.accessToken).toBe('stored-access-token');
      expect(result.current.state.activeHouseholdId).toBe('household-1');
    });

    it('retries the restore on open when a locked background launch could not read the keychain', async () => {
      // iOS launched us in the background with the phone locked: the
      // WHEN_UNLOCKED keychain read throws, so the first restore finds nothing.
      const appState = AppState as unknown as { currentState: string };
      const prevState = appState.currentState;
      appState.currentState = 'background';
      (SecureStore.getItemAsync as jest.Mock).mockRejectedValue(new Error('User interaction is not allowed.'));
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      try {
        const { result } = renderHook(() => useAuth(), { wrapper });
        await waitFor(() => expect(result.current.state.isLoading).toBe(false));
        expect(result.current.state.isAuthenticated).toBe(false);

        // The user unlocks and opens the app: the keychain is readable now.
        setSecureTokens('a1', 'r1');
        appState.currentState = 'active';
        const listeners = (AppState.addEventListener as jest.Mock).mock.calls
          .filter(([type]) => type === 'change')
          .map(([, fn]) => fn as (s: string) => Promise<void>);
        await act(async () => {
          await Promise.all(listeners.map((fn) => fn('active')));
        });

        await waitFor(() => expect(result.current.state.isAuthenticated).toBe(true));
        expect(result.current.state.accessToken).toBe('a1');
      } finally {
        appState.currentState = prevState;
      }
    });

    it('should remain unauthenticated when storage is empty', async () => {
      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      expect(result.current.state.isAuthenticated).toBe(false);
    });
  });

  describe('login', () => {
    it('should authenticate and persist tokens on successful login', async () => {
      const mockResponse = {
        data: {
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
          token_type: 'bearer',
          user: { id: 1, email: 'user@example.com' },
        },
      };

      (authApi.post as jest.Mock).mockResolvedValue(mockResponse);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.login('user@example.com', 'password123');
      });

      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.user).toEqual({ id: 1, email: 'user@example.com' });
      expect(result.current.state.accessToken).toBe('new-access-token');
      // Tokens are persisted to the OS keychain (not AsyncStorage). The third
      // arg is the keychain-accessibility options object (added for biometric
      // login); default (no opt-in) writes are ungated but device-only.
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_access_token',
        'new-access-token',
        expect.any(Object),
      );
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'new-refresh-token',
        expect.any(Object),
      );
    });

    it('should propagate error on failed login', async () => {
      (authApi.post as jest.Mock).mockRejectedValue(new Error('Invalid credentials'));

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      await expect(
        act(async () => {
          await result.current.login('bad@email.com', 'wrong');
        })
      ).rejects.toThrow('Invalid credentials');

      expect(result.current.state.isAuthenticated).toBe(false);
    });
  });

  describe('loginWithCode (QR sign-in)', () => {
    it('redeems the code and signs in like a password login', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({
        data: {
          access_token: 'code-access-token',
          refresh_token: 'code-refresh-token',
          token_type: 'bearer',
          user: { id: 3, email: 'qr@example.com' },
        },
      });
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.loginWithCode('ABCD1234');
      });

      expect(authApi.post).toHaveBeenCalledWith('/auth/signin-codes/redeem', { code: 'ABCD1234' });
      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.user).toEqual({ id: 3, email: 'qr@example.com' });
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'code-refresh-token',
        expect.any(Object),
      );
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('@jarvis/must_change_password');
    });

    it('lands on the password gate when the account must change its password', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({
        data: {
          access_token: 'a',
          refresh_token: 'r',
          token_type: 'bearer',
          user: { id: 3, email: 'qr@example.com' },
          must_change_password: true,
        },
      });
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.loginWithCode('c');
      });

      expect(result.current.state.mustChangePassword).toBe(true);
      // No password was typed, so the gate asks for the current one.
      expect(result.current.hasTempPassword()).toBe(false);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith('@jarvis/must_change_password', 'true');
    });

    it('stays signed out when the code is expired or used (401)', async () => {
      const err = Object.assign(new Error('Request failed with status code 401'), {
        response: { status: 401, data: { detail: 'Invalid or expired sign-in code' } },
      });
      (authApi.post as jest.Mock).mockRejectedValue(err);

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await expect(
        act(async () => {
          await result.current.loginWithCode('old');
        }),
      ).rejects.toBe(err);

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    });

    it('with another server: redeems there and only stores the session, issued by that server', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({
        data: {
          access_token: 'far-access',
          refresh_token: 'far-refresh',
          token_type: 'bearer',
          user: { id: 4, email: 'far@example.com' },
        },
      });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.loginWithCode('code', {
          configServiceUrl: 'http://far:7700',
          authBaseUrl: 'http://far:7701',
        });
      });

      expect(authApi.post).toHaveBeenCalledWith('http://far:7701/auth/signin-codes/redeem', { code: 'code' });
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith('jarvis_refresh_token', 'far-refresh', expect.any(Object));
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(SESSION_SERVER, 'http://far:7700');
      // Not signed in on the current server: the caller points the app there and the remount restores it.
      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.hasStoredSession).toBe(true);
    });
  });

  describe('the stored session is bound to its server', () => {
    it('login records the server that issued the session', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({
        data: { access_token: 'a', refresh_token: 'r', token_type: 'bearer', user: { id: 1, email: 'u@e.com' } },
      });
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));
      await act(async () => {
        await result.current.login('u@e.com', 'pw');
      });

      expect(AsyncStorage.setItem).toHaveBeenCalledWith(SESSION_SERVER, 'http://localhost:7700');
      expect(result.current.state.hasStoredSession).toBe(true);
    });

    it('restores a session issued by the server the app is pointed at', async () => {
      setSecureTokens('a1', 'r1');
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === SESSION_SERVER ? 'http://LOCALHOST:7700/' : null),
      );
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      expect(result.current.state.isAuthenticated).toBe(true);
    });

    it('leaves a session another server issued unread: never restored, never sent', async () => {
      setSecureTokens('a1', 'r1');
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === SESSION_SERVER ? 'http://evil.example:7700' : null),
      );
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', null],
      ]);

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.hasStoredSession).toBe(true);
      expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
      expect(authApi.post).not.toHaveBeenCalled();

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.unlockWithBiometrics();
      });
      expect(ok).toBe(false);
      expect(result.current.state.isAuthenticated).toBe(false);
      expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    });

    it('a signed-out phone with an empty keychain has no stored session', async () => {
      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      expect(result.current.state.hasStoredSession).toBe(false);
    });
  });

  describe('register', () => {
    it('should authenticate and set household on successful registration', async () => {
      const mockResponse = {
        data: {
          access_token: 'reg-access-token',
          refresh_token: 'reg-refresh-token',
          token_type: 'bearer',
          user: { id: 2, email: 'new@example.com' },
          household_id: 'new-household-1',
        },
      };

      (authApi.post as jest.Mock).mockResolvedValue(mockResponse);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.register('new@example.com', 'Password1');
      });

      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.user).toEqual({ id: 2, email: 'new@example.com' });
      expect(result.current.state.activeHouseholdId).toBe('new-household-1');
    });
  });

  describe('temp-password flow (must_change_password)', () => {
    const tempLoginResponse = {
      data: {
        access_token: 'temp-access-token',
        refresh_token: 'temp-refresh-token',
        token_type: 'bearer',
        user: { id: 7, email: 'reset@example.com' },
        must_change_password: true,
      },
    };
    const changeResponse = {
      data: {
        access_token: 'fresh-access-token',
        refresh_token: 'fresh-refresh-token',
        token_type: 'bearer',
        user: { id: 7, email: 'reset@example.com' },
        must_change_password: false,
      },
    };

    it('login with a temp password sets and persists the gate flag', async () => {
      (authApi.post as jest.Mock).mockResolvedValue(tempLoginResponse);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('reset@example.com', 'temp-pass-1234');
      });

      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.mustChangePassword).toBe(true);
      expect(result.current.hasTempPassword()).toBe(true);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        '@jarvis/must_change_password',
        'true',
      );
    });

    it('normal login leaves the gate off', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({
        data: {
          access_token: 'a',
          refresh_token: 'r',
          token_type: 'bearer',
          user: { id: 1, email: 'user@example.com' },
        },
      });
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('user@example.com', 'password123');
      });

      expect(result.current.state.mustChangePassword).toBe(false);
      expect(result.current.hasTempPassword()).toBe(false);
    });

    it('changePassword uses the in-memory temp password, adopts the fresh pair, and clears the gate', async () => {
      (authApi.post as jest.Mock).mockImplementation((url: string) =>
        Promise.resolve(url === '/auth/change-password' ? changeResponse : tempLoginResponse),
      );
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('reset@example.com', 'temp-pass-1234');
      });
      await act(async () => {
        await result.current.changePassword('NewPassw0rd');
      });

      expect(authApi.post).toHaveBeenCalledWith(
        '/auth/change-password',
        { current_password: 'temp-pass-1234', new_password: 'NewPassw0rd' },
        { headers: { Authorization: 'Bearer temp-access-token' } },
      );
      expect(result.current.state.mustChangePassword).toBe(false);
      expect(result.current.state.accessToken).toBe('fresh-access-token');
      expect(result.current.state.refreshToken).toBe('fresh-refresh-token');
      expect(result.current.hasTempPassword()).toBe(false);
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('@jarvis/must_change_password');
      // The rotated pair must be durably persisted (server revoked the rest).
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'fresh-refresh-token',
        expect.any(Object),
      );
    });

    it('changePassword without a current password throws after a cold boot (no in-memory temp)', async () => {
      setSecureTokens('boot-access', 'boot-refresh');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 7, email: 'reset@example.com' })],
        ['@jarvis/active_household_id', null],
        ['@jarvis/must_change_password', 'true'],
      ]);

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      // Gate restored from storage, but the temp password is memory-only.
      expect(result.current.state.mustChangePassword).toBe(true);
      expect(result.current.hasTempPassword()).toBe(false);

      // No act(): the guard throws before any state update, and a rejected
      // act() poisons the act environment for every test after this one.
      await expect(result.current.changePassword('NewPassw0rd')).rejects.toThrow(
        'Current password is required.',
      );

      // With an explicit current password it goes through.
      (authApi.post as jest.Mock).mockResolvedValue(changeResponse);
      await act(async () => {
        await result.current.changePassword('NewPassw0rd', 'temp-pass-1234');
      });
      expect(result.current.state.mustChangePassword).toBe(false);
    });

    it('logout best-effort revokes the session server-side', async () => {
      (authApi.post as jest.Mock).mockResolvedValue(tempLoginResponse);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('reset@example.com', 'temp-pass-1234');
      });
      await act(async () => {
        await result.current.logout();
      });

      expect(authApi.post).toHaveBeenCalledWith('/auth/logout', {
        refresh_token: 'temp-refresh-token',
      });
      expect(result.current.state.isAuthenticated).toBe(false);
    });

    it('logout still succeeds when the server revoke fails', async () => {
      (authApi.post as jest.Mock).mockImplementation((url: string) =>
        url === '/auth/logout'
          ? Promise.reject(new Error('network down'))
          : Promise.resolve(tempLoginResponse),
      );
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('reset@example.com', 'temp-pass-1234');
      });
      await act(async () => {
        await result.current.logout();
      });

      expect(result.current.state.isAuthenticated).toBe(false);
    });
  });

  describe('logout', () => {
    it('should clear auth state and storage', async () => {
      // First, set up authenticated state
      const storedUser = { id: 1, email: 'test@example.com' };
      setSecureTokens('access-token', 'refresh-token');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify(storedUser)],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isAuthenticated).toBe(true);
      });

      await act(async () => {
        await result.current.logout();
      });

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.user).toBeNull();
      expect(result.current.state.accessToken).toBeNull();
      expect(AsyncStorage.multiRemove).toHaveBeenCalled();
      // Keychain tokens cleared too.
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('jarvis_access_token');
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('jarvis_refresh_token');
    });
  });

  describe('deleteAccount', () => {
    const authedStorage = () => {
      const storedUser = { id: 1, email: 'test@example.com' };
      setSecureTokens('access-token', 'refresh-token');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify(storedUser)],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });
    };

    it('calls the API with the current token, then wipes local state on success (204)', async () => {
      authedStorage();
      (deleteAccountApi as jest.Mock).mockResolvedValue(undefined);

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isAuthenticated).toBe(true);
      });

      await act(async () => {
        await result.current.deleteAccount('my-password');
      });

      // API called with password + the in-context access token
      expect(deleteAccountApi).toHaveBeenCalledWith('my-password', 'access-token');
      // clearUserData ran (it always enumerates storage via getAllKeys)
      expect(AsyncStorage.getAllKeys).toHaveBeenCalled();
      // ...and cleared the keychain tokens too.
      expect(SecureStore.deleteItemAsync).toHaveBeenCalled();
      // Auth state reset to unauthenticated → RootNavigator drops to AuthNavigator
      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.user).toBeNull();
      expect(result.current.state.accessToken).toBeNull();
      expect(result.current.state.isLoading).toBe(false);
    });

    it('surfaces "Incorrect password" on 401 and does NOT wipe (still authenticated)', async () => {
      authedStorage();
      (deleteAccountApi as jest.Mock).mockRejectedValue(new Error('Incorrect password'));

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isAuthenticated).toBe(true);
      });

      (AsyncStorage.getAllKeys as jest.Mock).mockClear();

      await expect(
        act(async () => {
          await result.current.deleteAccount('wrong-password');
        }),
      ).rejects.toThrow('Incorrect password');

      // No local wipe — only a 204 wipes; a 401 leaves the user logged in
      expect(AsyncStorage.getAllKeys).not.toHaveBeenCalled();
      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.accessToken).toBe('access-token');
    });

    it('surfaces the server detail on 409 and does NOT wipe (still authenticated)', async () => {
      authedStorage();
      (deleteAccountApi as jest.Mock).mockRejectedValue(
        new Error('Cannot delete account with nodes registered to it'),
      );

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isAuthenticated).toBe(true);
      });

      (AsyncStorage.getAllKeys as jest.Mock).mockClear();

      await expect(
        act(async () => {
          await result.current.deleteAccount('my-password');
        }),
      ).rejects.toThrow('Cannot delete account with nodes registered to it');

      expect(AsyncStorage.getAllKeys).not.toHaveBeenCalled();
      expect(result.current.state.isAuthenticated).toBe(true);
    });

    it('forces unauthenticated state even if clearUserData throws after a successful 204', async () => {
      authedStorage();
      (deleteAccountApi as jest.Mock).mockResolvedValue(undefined);
      // Make the local wipe blow up; deleteAccount must still drop auth state.
      (AsyncStorage.getAllKeys as jest.Mock).mockRejectedValueOnce(new Error('storage offline'));

      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isAuthenticated).toBe(true);
      });

      await act(async () => {
        // clearUserData's failure is swallowed by the finally; deleteAccount resolves
        await result.current.deleteAccount('my-password').catch(() => {});
      });

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.accessToken).toBeNull();
    });
  });

  describe('biometric login', () => {
    const BIOMETRIC_FLAG = '@jarvis/biometric_login_enabled';

    it('login with enableBiometric:true records the opt-in and gates the refresh token', async () => {
      (SecureStore.canUseBiometricAuthentication as jest.Mock).mockReturnValue(true);
      // The opt-in write is reflected back on read (login persists it before the
      // token write, so the gate sees it).
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === BIOMETRIC_FLAG ? 'true' : null),
      );
      (authApi.post as jest.Mock).mockResolvedValue({
        data: {
          access_token: 'a1',
          refresh_token: 'r1',
          token_type: 'bearer',
          user: { id: 1, email: 'u@e.com' },
        },
      });
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      await act(async () => {
        await result.current.login('u@e.com', 'pw', { enableBiometric: true });
      });

      // Opt-in persisted as a boolean (never the token itself).
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(BIOMETRIC_FLAG, 'true');
      expect(result.current.state.biometricEnabled).toBe(true);
      // Refresh token written with requireAuthentication; access token without.
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'r1',
        expect.objectContaining({ requireAuthentication: true }),
      );
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_access_token',
        'a1',
        expect.not.objectContaining({ requireAuthentication: true }),
      );
    });

    it('bootstrap stays unauthenticated (without clearing tokens) when the biometric read is cancelled', async () => {
      (SecureStore.canUseBiometricAuthentication as jest.Mock).mockReturnValue(true);
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === BIOMETRIC_FLAG ? 'true' : null),
      );
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', null],
      ]);
      // Access read succeeds; the gated refresh read throws (user cancelled).
      (SecureStore.getItemAsync as jest.Mock).mockImplementation((key: string) => {
        if (key === 'jarvis_access_token') return Promise.resolve('a1');
        if (key === 'jarvis_refresh_token') return Promise.reject(new Error('UserCancel'));
        return Promise.resolve(null);
      });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      // Locked out → drops to the login screen, but the opt-in survives so the
      // "Unlock" retry button shows. Tokens are NOT deleted on cancel.
      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.biometricEnabled).toBe(true);
      expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith('jarvis_refresh_token');
      // The locked session still counts: a QR sign-in link must not move this phone.
      expect(result.current.state.hasStoredSession).toBe(true);
    });

    it('preserves biometricEnabled when bootstrap throws unexpectedly (Unlock button survives)', async () => {
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === BIOMETRIC_FLAG ? 'true' : null),
      );
      // Make the bootstrap body throw AFTER the flag read.
      (AsyncStorage.multiGet as jest.Mock).mockRejectedValue(new Error('storage offline'));

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      expect(result.current.state.isAuthenticated).toBe(false);
      expect(result.current.state.biometricEnabled).toBe(true);
    });

    it('unlockWithBiometrics authenticates when the gated read succeeds', async () => {
      (SecureStore.canUseBiometricAuthentication as jest.Mock).mockReturnValue(true);
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 7, email: 'z@e.com' })],
        ['@jarvis/active_household_id', 'hh-9'],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));
      expect(result.current.state.isAuthenticated).toBe(false);

      // Now the keychain releases the tokens (biometric passed).
      setSecureTokens('a7', 'r7');
      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.unlockWithBiometrics();
      });

      expect(ok).toBe(true);
      expect(result.current.state.isAuthenticated).toBe(true);
      expect(result.current.state.user).toEqual({ id: 7, email: 'z@e.com' });
      expect(result.current.state.activeHouseholdId).toBe('hh-9');
    });

    it('setBiometricEnabled(false) re-keys the refresh token ungated', async () => {
      (SecureStore.canUseBiometricAuthentication as jest.Mock).mockReturnValue(true);
      const storedUser = { id: 1, email: 'u@e.com' };
      setSecureTokens('a1', 'r1');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify(storedUser)],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isAuthenticated).toBe(true));

      (SecureStore.setItemAsync as jest.Mock).mockClear();
      await act(async () => {
        await result.current.setBiometricEnabled(false);
      });

      expect(AsyncStorage.setItem).toHaveBeenCalledWith(BIOMETRIC_FLAG, 'false');
      expect(result.current.state.biometricEnabled).toBe(false);
      // The stored refresh token is rewritten immediately, ungated.
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'r1',
        expect.not.objectContaining({ requireAuthentication: true }),
      );
    });
  });

  describe('background presence (Phase 3)', () => {
    const BG_FLAG = '@jarvis/bg_presence_enabled';
    const AFTER_FIRST_UNLOCK = 'afterFirstUnlockThisDeviceOnly';
    const WHEN_UNLOCKED = 'whenUnlockedThisDeviceOnly';

    const authed = () => {
      setSecureTokens('a1', 'r1');
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', null],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });
    };

    it('setBackgroundPresence(true) persists the opt-in AND re-keys tokens background-readable', async () => {
      authed();
      // Reflect the bg opt-in on read so setTokens' accessibility decision sees it.
      (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
        Promise.resolve(key === BG_FLAG ? 'true' : null),
      );

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isAuthenticated).toBe(true));

      (SecureStore.setItemAsync as jest.Mock).mockClear();
      await act(async () => {
        await result.current.setBackgroundPresence(true);
      });

      expect(AsyncStorage.setItem).toHaveBeenCalledWith(BG_FLAG, 'true');
      // The core Phase-3 promise: the headless geofence task must be able to
      // read/rotate the refresh token while the phone is LOCKED.
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'r1',
        expect.objectContaining({ keychainAccessible: AFTER_FIRST_UNLOCK }),
      );
    });

    it('setBackgroundPresence(false) persists off AND re-keys tokens back to WHEN_UNLOCKED', async () => {
      authed(); // getItem defaults to null → bg off → WHEN_UNLOCKED policy

      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.state.isAuthenticated).toBe(true));

      (SecureStore.setItemAsync as jest.Mock).mockClear();
      await act(async () => {
        await result.current.setBackgroundPresence(false);
      });

      expect(AsyncStorage.setItem).toHaveBeenCalledWith(BG_FLAG, 'false');
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'jarvis_refresh_token',
        'r1',
        expect.objectContaining({ keychainAccessible: WHEN_UNLOCKED }),
      );
    });
  });

  // Resume must neither spend a refresh it doesn't need (each rotation is a
  // chance for the phone to lose the new token) nor swap a newer in-memory
  // pair for an older keychain copy (a rotation whose keychain write failed
  // while the phone was locked). Either one ended in a sign-out.
  describe('resume', () => {
    const jwt = (expInSeconds: number): string => {
      const exp = Math.floor(Date.now() / 1000) + expInSeconds;
      const b64 = (o: object) =>
        Buffer.from(JSON.stringify(o)).toString('base64url');
      return `${b64({ alg: 'none' })}.${b64({ exp, n: Math.random() })}.sig`;
    };
    const resume = async () => {
      const listeners = (AppState.addEventListener as jest.Mock).mock.calls
        .filter(([type]) => type === 'change')
        .map(([, fn]) => fn as (s: string) => Promise<void>);
      await act(async () => {
        await Promise.all(listeners.map((fn) => fn('active')));
      });
    };
    const refreshCalls = () =>
      (authApi.post as jest.Mock).mock.calls.filter(([url]) => url === '/auth/refresh');
    const signedIn = async (access: string, refresh: string) => {
      setSecureTokens(access, refresh);
      (AsyncStorage.multiGet as jest.Mock).mockResolvedValue([
        ['@jarvis/user', JSON.stringify({ id: 1, email: 'u@e.com' })],
        ['@jarvis/active_household_id', 'household-1'],
      ]);
      (authApi.get as jest.Mock).mockResolvedValue({ data: [] });
      const hook = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(hook.result.current.state.isAuthenticated).toBe(true));
      return hook;
    };

    it('does not refresh when the access token is still good', async () => {
      await signedIn(jwt(25 * 60), 'r1');
      await resume();
      expect(refreshCalls()).toHaveLength(0);
    });

    it('refreshes when the access token is about to expire', async () => {
      (authApi.post as jest.Mock).mockResolvedValue({ data: { access_token: jwt(1800), refresh_token: 'r2' } });
      const { result } = await signedIn(jwt(60), 'r1');
      await resume();
      expect(refreshCalls()).toEqual([['/auth/refresh', { refresh_token: 'r1' }]]);
      await waitFor(() => expect(result.current.state.refreshToken).toBe('r2'));
    });

    it('keeps a newer in-memory pair over an older keychain copy', async () => {
      const oldAccess = jwt(60);
      const newAccess = jwt(1800);
      const { result } = await signedIn(oldAccess, 'r1');
      // A refresh rotates r1 -> r2, but the keychain write fails (phone locked),
      // so the keychain still holds the old pair.
      (SecureStore.setItemAsync as jest.Mock).mockRejectedValue(new Error('User interaction is not allowed.'));
      (authApi.post as jest.Mock).mockResolvedValue({ data: { access_token: newAccess, refresh_token: 'r2' } });
      await act(async () => {
        await result.current.refreshAccessToken();
      });
      expect(result.current.state.refreshToken).toBe('r2');
      (authApi.post as jest.Mock).mockClear();

      await resume();
      expect(result.current.state.refreshToken).toBe('r2');
      expect(result.current.state.accessToken).toBe(newAccess);
      expect(refreshCalls()).toHaveLength(0);
    });

    it('adopts a newer keychain pair the background task rotated', async () => {
      const { result } = await signedIn(jwt(60), 'r1');
      const bgAccess = jwt(1800);
      setSecureTokens(bgAccess, 'r9');
      await resume();
      expect(result.current.state.refreshToken).toBe('r9');
      expect(result.current.state.accessToken).toBe(bgAccess);
      expect(refreshCalls()).toHaveLength(0);
    });
  });

  describe('setActiveHousehold', () => {
    it('should update active household in state and storage', async () => {
      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.setActiveHousehold('household-123');
      });

      expect(result.current.state.activeHouseholdId).toBe('household-123');
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        '@jarvis/active_household_id',
        'household-123'
      );
    });

    it('should remove from storage when set to null', async () => {
      const { result } = renderHook(() => useAuth(), { wrapper });

      await waitFor(() => {
        expect(result.current.state.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.setActiveHousehold(null);
      });

      expect(result.current.state.activeHouseholdId).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
        '@jarvis/active_household_id'
      );
    });
  });
});
