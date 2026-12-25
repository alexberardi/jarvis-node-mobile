import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { setK2UserId } from '../services/k2Service';
import { clearUserData } from '../services/clearUserData';
import { useConfig } from '../contexts/ConfigContext';

import { AppState, Platform } from 'react-native';

import { configureApiClient, ForceLogoutReason, refreshAuthToken } from '../api/apiClient';
import authApi from '../api/authApi';
import { deleteAccount as deleteAccountApi } from '../api/accountApi';

export interface AuthUser {
  id: number;
  email: string;
  username?: string;
  /** Optional friendly name (jarvisd). Missing or null on older servers. */
  display_name?: string | null;
  /** Set up Jarvis on this server (jarvisd's UserOut); missing on older logins and servers. */
  is_superuser?: boolean;
}

export type HouseholdRole = 'admin' | 'power_user' | 'member';

export interface Household {
  id: string;
  name: string;
  role: HouseholdRole;
  created_at: string;
}

export interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  /** Tokens are in the keychain, signed in or not (a cancelled biometric unlock, or a
   *  session issued by another server). A QR sign-in link is refused while true. */
  hasStoredSession: boolean;
  isLoading: boolean;
  households: Household[];
  activeHouseholdId: string | null;
  /** User has opted in to biometric login (refresh token gated behind Face/Touch ID). */
  biometricEnabled: boolean;
  /** Session was opened with an admin-issued temporary password — the app is
   *  gated behind ForcePasswordChangeScreen until a real one is set. */
  mustChangePassword: boolean;
  /** Why the app last signed the user out on its own (shown on the login
   *  screen). Null after a manual logout and once the user signs in again. */
  signOutNotice: string | null;
  /** Bumped every time a session is (re)established — login, register,
   *  password change, cold-boot restore — so per-session side effects such as
   *  push-token registration can re-run. */
  sessionEpoch: number;
}

/** Login-screen notices for a sign-out the app did on its own. */
export const SIGN_OUT_NOTICES: Record<ForceLogoutReason, string> = {
  password_reset: 'Your password was reset. Sign in to set a new one.',
  session_expired: 'Your session has ended. Please sign in again.',
};

type AuthResponse = {
  access_token: string;
  refresh_token: string;
  token_type: 'bearer';
  user: AuthUser;
  must_change_password?: boolean;
};

type RegisterResponse = AuthResponse & {
  household_id: string;
};

import {
  USER_KEY,
  ACTIVE_HOUSEHOLD_KEY,
  MUST_CHANGE_PASSWORD_KEY,
  BG_PRESENCE_ENABLED_KEY,
  SESSION_SERVER_KEY,
} from '../config/storageKeys';
import {
  getTokens,
  setTokens,
  setAccessToken,
  isBiometricLoginEnabled,
  setBiometricLoginEnabled,
  biometricCapable,
  readTokenForBg,
  decodeJwtExpSeconds,
} from '../services/tokenStorage';
import { sameServer } from '../utils/signinLink';

const initialState: AuthState = {
  user: null,
  accessToken: null,
  refreshToken: null,
  isAuthenticated: false,
  hasStoredSession: false,
  isLoading: true,
  households: [],
  activeHouseholdId: null,
  biometricEnabled: false,
  mustChangePassword: false,
  signOutNotice: null,
  sessionEpoch: 0,
};

const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
// Resume refreshes only an access token this close to expiry: every rotation is
// a chance to lose the new refresh token if the app is suspended mid-reply.
const RESUME_REFRESH_SKEW_SECONDS = 5 * 60;

/** Access-token expiry in seconds, 0 when absent or unreadable. */
const accessExp = (token: string | null): number => (token && decodeJwtExpSeconds(token)) || 0;

type AuthContextValue = {
  state: AuthState;
  login: (email: string, password: string, opts?: { enableBiometric?: boolean }) => Promise<void>;
  /** Sign in with a one-use code from a QR sign-in link (SIMPLE-SETUP N2). Rejects with the
   *  server's error (401 for an expired or used code). With `server`, redeems on that server
   *  and only stores the session (issued by it) for the caller to point the app there. */
  loginWithCode: (code: string, server?: { configServiceUrl: string; authBaseUrl: string }) => Promise<void>;
  register: (email: string, password: string, username?: string, inviteCode?: string) => Promise<void>;
  /** Change the account password. `currentPassword` may be omitted right after
   *  a temp-password login (the login form's password is held in memory); after
   *  a cold boot it must be provided. Persists the fresh token pair the server
   *  returns and clears the must-change gate. */
  changePassword: (newPassword: string, currentPassword?: string) => Promise<void>;
  /** Whether the temp password from this session's login is still in memory
   *  (i.e. ForcePasswordChangeScreen doesn't need to ask for it). */
  hasTempPassword: () => boolean;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  refreshAccessToken: () => Promise<string | null>;
  /** Merge server-confirmed profile fields (e.g. display_name) into the
   *  signed-in user and persist them. */
  updateUser: (patch: Partial<AuthUser>) => Promise<void>;
  bootstrapAuth: () => Promise<void>;
  fetchHouseholds: () => Promise<Household[]>;
  setActiveHousehold: (householdId: string | null) => Promise<void>;
  switchHousehold: (householdId: string) => Promise<void>;
  /** Unlock a stored session via the OS biometric prompt (reads the gated
   *  refresh token). Returns true on success. Used by the "Unlock" retry
   *  button after a cancelled cold-boot prompt. */
  unlockWithBiometrics: () => Promise<boolean>;
  /** Turn biometric login on/off; re-keys the stored refresh token immediately. */
  setBiometricEnabled: (enabled: boolean) => Promise<void>;
  /** Turn background presence (Phase 3) on/off; re-keys the stored tokens so the
   *  headless geofence task can read/rotate them while the device is locked. */
  setBackgroundPresence: (enabled: boolean) => Promise<void>;
  /** Whether this device can enforce biometric login (enrolled strong biometrics). */
  biometricAvailable: boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const parseUser = (value: string | null): AuthUser | null => {
  if (!value) return null;
  try {
    return JSON.parse(value) as AuthUser;
  } catch (parseError) {
    console.debug('[AuthContext] Failed to parse stored user JSON:', parseError instanceof Error ? parseError.message : parseError);
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AuthState>(initialState);
  const queryClient = useQueryClient();
  const { rediscover, config } = useConfig();
  // The server the app is pointed at now: a stored session is used only on the server that
  // issued it (SESSION_SERVER_KEY).
  const serverRef = React.useRef(config.configServiceUrl);
  serverRef.current = config.configServiceUrl;

  // Ref to always have current tokens for the API client interceptor
  const stateRef = React.useRef(state);
  stateRef.current = state;

  // Held in memory ONLY (never persisted) so the forced-change screen can
  // submit the temp password without making the user retype it. Null after a
  // cold boot — the screen then asks for the current (temp) password.
  const tempPasswordRef = React.useRef<string | null>(null);

  const persistAuth = useCallback(
    async (payload: {
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
      mustChangePassword?: boolean;
    }) => {
      const { accessToken, refreshToken, user, mustChangePassword = false } = payload;
      // One state update: a temp-password session must never render (even
      // once) as authenticated-and-ungated, or the main app mounts and fires
      // queries that 403 password_change_required.
      setState((prev) => ({
        ...prev,
        user,
        accessToken,
        refreshToken,
        isAuthenticated: true,
        hasStoredSession: true,
        mustChangePassword,
        signOutNotice: null,
        sessionEpoch: prev.sessionEpoch + 1,
      }));
      // Scope K2 storage to current user so different users on the
      // same device cannot read each other's node encryption keys.
      setK2UserId(String(user.id));
      // Tokens go to the OS keychain; the (non-secret) user blob to AsyncStorage.
      await Promise.all([
        setTokens(accessToken, refreshToken),
        AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
        serverRef.current
          ? AsyncStorage.setItem(SESSION_SERVER_KEY, serverRef.current)
          : AsyncStorage.removeItem(SESSION_SERVER_KEY),
      ]);
    },
    [],
  );

  const updateUser = useCallback(async (patch: Partial<AuthUser>): Promise<void> => {
    const current = stateRef.current.user;
    if (!current) return;
    const user = { ...current, ...patch };
    setState((prev) => ({ ...prev, user }));
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  }, []);

  const setActiveHousehold = useCallback(async (householdId: string | null): Promise<void> => {
    setState((prev) => ({ ...prev, activeHouseholdId: householdId }));
    if (householdId) {
      await AsyncStorage.setItem(ACTIVE_HOUSEHOLD_KEY, householdId);
    } else {
      await AsyncStorage.removeItem(ACTIVE_HOUSEHOLD_KEY);
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string, opts?: { enableBiometric?: boolean }) => {
      const res = await authApi.post<AuthResponse>('/auth/login', { email, password });
      // Record the opt-in BEFORE persisting so the refresh token is written with
      // the correct (gated/ungated) keychain policy on this very first write.
      if (opts && typeof opts.enableBiometric === 'boolean') {
        await setBiometricLoginEnabled(opts.enableBiometric);
      }
      const mustChange = !!res.data.must_change_password;
      tempPasswordRef.current = mustChange ? password : null;
      await persistAuth({
        accessToken: res.data.access_token,
        refreshToken: res.data.refresh_token,
        user: res.data.user,
        mustChangePassword: mustChange,
      });
      // Persisted so a kill/cold-boot mid-flow still lands on the gate.
      if (mustChange) {
        await AsyncStorage.setItem(MUST_CHANGE_PASSWORD_KEY, 'true');
      } else {
        await AsyncStorage.removeItem(MUST_CHANGE_PASSWORD_KEY);
      }
      if (opts && typeof opts.enableBiometric === 'boolean') {
        const enabled = opts.enableBiometric;
        setState((prev) => ({ ...prev, biometricEnabled: enabled }));
      }
    },
    [persistAuth],
  );

  // QR sign-in: the server answers the redeem as it does /auth/login. No password was typed,
  // so a must-change gate asks for the current one.
  //
  // With `server` (a link naming a server the app isn't pointed at), the code is redeemed on
  // that server and the session only stored, issued by it: the caller points the app there
  // next, and the remount restores the session. Nothing here touches the current server.
  const loginWithCode = useCallback(
    async (code: string, server?: { configServiceUrl: string; authBaseUrl: string }) => {
      const res = server
        ? await authApi.post<AuthResponse>(`${server.authBaseUrl}/auth/signin-codes/redeem`, { code })
        : await authApi.post<AuthResponse>('/auth/signin-codes/redeem', { code });
      const mustChange = !!res.data.must_change_password;
      tempPasswordRef.current = null;
      if (server) {
        await Promise.all([
          setTokens(res.data.access_token, res.data.refresh_token),
          AsyncStorage.setItem(USER_KEY, JSON.stringify(res.data.user)),
          AsyncStorage.setItem(SESSION_SERVER_KEY, server.configServiceUrl),
        ]);
        setState((prev) => ({ ...prev, hasStoredSession: true }));
      } else {
        await persistAuth({
          accessToken: res.data.access_token,
          refreshToken: res.data.refresh_token,
          user: res.data.user,
          mustChangePassword: mustChange,
        });
      }
      if (mustChange) {
        await AsyncStorage.setItem(MUST_CHANGE_PASSWORD_KEY, 'true');
      } else {
        await AsyncStorage.removeItem(MUST_CHANGE_PASSWORD_KEY);
      }
    },
    [persistAuth],
  );

  const changePassword = useCallback(
    async (newPassword: string, currentPassword?: string) => {
      const current = currentPassword ?? tempPasswordRef.current;
      if (!current) {
        throw new Error('Current password is required.');
      }
      const res = await authApi.post<AuthResponse>(
        '/auth/change-password',
        { current_password: current, new_password: newPassword },
        { headers: { Authorization: `Bearer ${stateRef.current.accessToken}` } },
      );
      // The server revoked every other session and returned a fresh pair —
      // adopt it, or the next refresh replays a revoked token and logs us out.
      await persistAuth({
        accessToken: res.data.access_token,
        refreshToken: res.data.refresh_token,
        user: res.data.user,
      });
      tempPasswordRef.current = null;
      await AsyncStorage.removeItem(MUST_CHANGE_PASSWORD_KEY);
    },
    [persistAuth],
  );

  const hasTempPassword = useCallback(() => tempPasswordRef.current != null, []);

  const register = useCallback(
    async (email: string, password: string, username?: string, inviteCode?: string) => {
      const res = await authApi.post<RegisterResponse>('/auth/register', {
        email,
        password,
        username,
        ...(inviteCode ? { invite_code: inviteCode } : {}),
      });
      await persistAuth({
        accessToken: res.data.access_token,
        refreshToken: res.data.refresh_token,
        user: res.data.user,
      });
      // Set the household from the registration response
      await setActiveHousehold(res.data.household_id);
    },
    [persistAuth, setActiveHousehold],
  );

  // `signOutNotice` explains an app-initiated sign-out on the login screen;
  // the user's own "Log Out" passes null. (Kept off the public `logout` so it
  // can stay a bare `onPress` handler.)
  const endSession = useCallback(async (signOutNotice: string | null) => {
    // Wipe all per-user / per-environment caches before resetting state.
    // Without this, dev-environment node IDs, K2 keys, cached service URLs,
    // and react-query data (devices/rooms/smartHomeConfig keyed by
    // householdId) bleed into the next environment the user logs into.
    // A "Log Out" tap must ALWAYS log the user out: swallow any cache-wipe
    // error (e.g. a storage failure) and still force the unauthenticated state.
    // logout() never rejects — the user is logged out regardless.
    //
    // Best-effort server-side revoke first (fire-and-forget): kills this
    // device's refresh-token family so the session actually ends server-side
    // instead of the token staying valid for 14 more days. Local logout never
    // waits on (or fails with) the network.
    const refreshToken = stateRef.current.refreshToken;
    if (refreshToken) {
      authApi.post('/auth/logout', { refresh_token: refreshToken }).catch(() => {});
    }
    tempPasswordRef.current = null;
    try {
      await clearUserData({ queryClient, rediscover });
    } catch (e) {
      console.warn('[AuthContext] logout cache wipe failed; logging out anyway:', e);
    } finally {
      // sessionEpoch stays monotonic so the next session never reuses a number.
      setState((prev) => ({
        ...initialState,
        isLoading: false,
        signOutNotice,
        sessionEpoch: prev.sessionEpoch,
      }));
    }
  }, [queryClient, rediscover]);

  const logout = useCallback(() => endSession(null), [endSession]);

  const deleteAccount = useCallback(
    async (password: string) => {
      // jarvis-auth orchestrates the full deletion (guards + downstream
      // purge to CC/notifications). We only call it once. A successful
      // 204 means the account is gone server-side, so we MUST wipe local
      // state — anything short of 204 throws and leaves the user logged in.
      await deleteAccountApi(password, stateRef.current.accessToken ?? '');

      // Mirror logout(): wipe per-user / per-environment caches, then drop
      // to the unauthenticated state (RootNavigator routes to AuthNavigator).
      // If clearUserData throws, still force the unauthenticated state in a
      // finally — never leave the user authenticated against a deleted account.
      try {
        await clearUserData({ queryClient, rediscover });
      } finally {
        setState((prev) => ({
          ...initialState,
          isLoading: false,
          sessionEpoch: prev.sessionEpoch,
        }));
      }
    },
    [queryClient, rediscover],
  );

  // Always the latest endSession, so the bridge below is wired exactly once:
  // re-running configureApiClient would reset its forced-logout dedupe.
  // Set when cold-boot restore found no session while the app was not active.
  // iOS can launch us in the background with the phone locked, where the
  // WHEN_UNLOCKED keychain read fails: retry once the user actually opens the app.
  const retryRestoreRef = React.useRef(false);
  const endSessionRef = React.useRef(endSession);
  endSessionRef.current = endSession;

  // Wire up the API client interceptor so all apiClient requests
  // automatically attach the current token and retry on 401.
  useEffect(() => {
    configureApiClient({
      getAccessToken: () => stateRef.current.accessToken,
      getRefreshToken: () => stateRef.current.refreshToken,
      updateTokens: async (access: string, refresh: string) => {
        setState((prev) => ({ ...prev, accessToken: access, refreshToken: refresh, isAuthenticated: true }));
        // Await the keychain write: tokens are rotated server-side, so the new
        // refresh token must be durably persisted before the next refresh can
        // fire — otherwise a kill/cold-boot could replay the rotated token.
        await setTokens(access, refresh);
      },
      // The API client decided the session is over (dead refresh token, or a
      // temp-password reset). It dedupes bursts; we sign out and explain why.
      onForceLogout: (reason: ForceLogoutReason) => {
        endSessionRef.current(SIGN_OUT_NOTICES[reason]);
      },
      isPasswordChangePending: () =>
        stateRef.current.isAuthenticated && stateRef.current.mustChangePassword,
    });
  }, []);

  // Delegate to the shared single-flight in apiClient so the background timer,
  // the AppState-resume refresh, and the 401 interceptor can never double-spend
  // the rotated refresh token. State + keychain are updated via the
  // `updateTokens` bridge wired in configureApiClient above; a genuinely dead
  // session force-logs-out from inside doRefresh.
  const refreshAccessToken = useCallback((): Promise<string | null> => refreshAuthToken(), []);

  const fetchHouseholds = useCallback(async (): Promise<Household[]> => {
    if (!state.accessToken) return [];
    try {
      const res = await authApi.get<Household[]>('/households', {
        headers: { Authorization: `Bearer ${state.accessToken}` },
      });
      const households = res.data;
      setState((prev) => ({ ...prev, households }));
      return households;
    } catch (error) {
      console.debug('[AuthContext] Fetch households failed:', error instanceof Error ? error.message : error);
      return [];
    }
  }, [state.accessToken]);

  const switchHousehold = useCallback(
    async (householdId: string) => {
      const res = await authApi.post<{ access_token: string; household_id: string }>(
        '/auth/switch-household',
        { household_id: householdId },
        { headers: { Authorization: `Bearer ${stateRef.current.accessToken}` } },
      );
      setState((prev) => ({ ...prev, accessToken: res.data.access_token }));
      await setAccessToken(res.data.access_token);
      await setActiveHousehold(res.data.household_id);
    },
    [setActiveHousehold],
  );

  // Whether the stored session was issued by the server the app is pointed at now. A
  // session stored before the server was recorded fits whatever server is set.
  const sessionFitsServer = useCallback(async (): Promise<boolean> => {
    const issuedBy = await AsyncStorage.getItem(SESSION_SERVER_KEY);
    return !issuedBy || sameServer(issuedBy, serverRef.current);
  }, []);

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    try {
      if (!(await sessionFitsServer())) return false;
      // Reading the gated refresh token triggers the OS biometric prompt.
      const { accessToken, refreshToken } = await getTokens();
      const stored = await AsyncStorage.multiGet([
        USER_KEY,
        ACTIVE_HOUSEHOLD_KEY,
        MUST_CHANGE_PASSWORD_KEY,
      ]);
      const user = parseUser(stored[0][1]);
      const activeHouseholdId = stored[1][1] || null;
      const mustChangePassword = stored[2]?.[1] === 'true';

      if (accessToken && refreshToken && user) {
        setK2UserId(String(user.id));
        setState((prev) => ({
          user,
          accessToken,
          refreshToken,
          isAuthenticated: true,
          hasStoredSession: true,
          isLoading: false,
          households: [],
          activeHouseholdId,
          biometricEnabled: true,
          mustChangePassword,
          signOutNotice: null,
          sessionEpoch: prev.sessionEpoch + 1,
        }));
        return true;
      }
      return false;
    } catch (error) {
      console.debug('[AuthContext] Biometric unlock failed:', error instanceof Error ? error.message : error);
      return false;
    }
  }, [sessionFitsServer]);

  const setBiometricEnabled = useCallback(async (enabled: boolean): Promise<void> => {
    await setBiometricLoginEnabled(enabled);
    setState((prev) => ({ ...prev, biometricEnabled: enabled }));
    // Re-key the stored refresh token immediately so the change takes effect on
    // the very next cold boot — don't wait for the next login/refresh to rewrite.
    // (This also destroys any ungated background copy the instant biometrics are
    // turned on, since setTokens now gates the refresh token — biometric wins.)
    const { accessToken, refreshToken } = stateRef.current;
    if (accessToken && refreshToken) {
      await setTokens(accessToken, refreshToken);
    }
  }, []);

  // Persist the background-presence opt-in (Phase 3) and re-key the stored
  // tokens so keychain accessibility matches: bg on → AFTER_FIRST_UNLOCK (the
  // headless geofence task can read/rotate them while the phone is locked);
  // bg off → back to WHEN_UNLOCKED. The BG key is written here (not via
  // presenceService) to keep AuthContext free of the expo-location import graph.
  // Mirrors setBiometricEnabled; the actual geofence start/stop lives in the
  // settings screen (it needs the home coordinate + permission flow).
  const setBackgroundPresence = useCallback(async (enabled: boolean): Promise<void> => {
    // Android has no background presence (no ACCESS_BACKGROUND_LOCATION — see
    // presenceService.BACKGROUND_PRESENCE_SUPPORTED), so only `false` is ever
    // stored there. The settings screen already hides the switch; this keeps
    // the flag honest for any other caller.
    const on = enabled && Platform.OS !== 'android';
    await AsyncStorage.setItem(BG_PRESENCE_ENABLED_KEY, on ? 'true' : 'false');
    const { accessToken, refreshToken } = stateRef.current;
    if (accessToken && refreshToken) {
      await setTokens(accessToken, refreshToken);
    }
  }, []);

  const bootstrapAuth = useCallback(async () => {
    // Read outside the try so the catch branch can still surface the "Unlock"
    // retry button (isBiometricLoginEnabled has its own internal catch → false).
    const biometricEnabled = await isBiometricLoginEnabled();
    try {
      // A session another server issued stays in the keychain unread (no prompt, never
      // sent): the app is pointed elsewhere now. Signing in again replaces it.
      if (!(await sessionFitsServer())) {
        setState({
          ...initialState,
          isLoading: false,
          hasStoredSession: true,
          biometricEnabled,
        });
        return;
      }
      // Tokens come from the keychain (migrating any legacy AsyncStorage copy);
      // the user blob and active household id stay in AsyncStorage. When
      // biometric login is on, getTokens() prompts here — a cancel returns a
      // null refresh token (session locked, tokens left intact).
      const { accessToken, refreshToken, biometricCancelled } = await getTokens();
      const stored = await AsyncStorage.multiGet([
        USER_KEY,
        ACTIVE_HOUSEHOLD_KEY,
        MUST_CHANGE_PASSWORD_KEY,
      ]);
      const user = parseUser(stored[0][1]);
      const activeHouseholdId = stored[1][1] || null;
      const mustChangePassword = stored[2]?.[1] === 'true';

      if (accessToken && refreshToken && user) {
        setK2UserId(String(user.id));
        setState((prev) => ({
          user,
          accessToken,
          refreshToken,
          isAuthenticated: true,
          hasStoredSession: true,
          isLoading: false,
          households: [],
          activeHouseholdId,
          biometricEnabled,
          mustChangePassword,
          signOutNotice: null,
          sessionEpoch: prev.sessionEpoch + 1,
        }));
      } else {
        // Unauthenticated (or biometric cancelled). Keep biometricEnabled so the
        // login screen offers an "Unlock" retry instead of only a password form.
        retryRestoreRef.current = AppState.currentState !== 'active';
        setState({
          ...initialState,
          isLoading: false,
          hasStoredSession: !!(accessToken || refreshToken || biometricCancelled),
          biometricEnabled,
        });
      }
    } catch (error) {
      console.debug('[AuthContext] Bootstrap auth failed:', error instanceof Error ? error.message : error);
      retryRestoreRef.current = AppState.currentState !== 'active';
      setState({
        ...initialState,
        isLoading: false,
        biometricEnabled,
      });
    }
  }, [sessionFitsServer]);

  useEffect(() => {
    bootstrapAuth();
  }, [bootstrapAuth]);

  useEffect(() => {
    if (!state.isAuthenticated) return;
    const timer = setInterval(() => {
      refreshAccessToken().catch((refreshError) => {
        // best-effort; if refresh fails, next guarded request will trigger logout
        console.debug('[AuthContext] Background token refresh failed:', refreshError instanceof Error ? refreshError.message : refreshError);
      });
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [state.isAuthenticated, refreshAccessToken]);

  // Proactively refresh on foreground. iOS suspends the JS interval timer while
  // the app is backgrounded, so after a long background the access token is
  // stale and the resume burst of screen queries would all 401 at once.
  // Refresh once up front (shared single-flight) so they carry a fresh token —
  // and so a genuinely dead session logs out immediately (via doRefresh)
  // instead of lingering behind borked node/device screens.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      if (next === 'active' && retryRestoreRef.current && !stateRef.current.isAuthenticated) {
        retryRestoreRef.current = false;
        await bootstrapAuth();
        return;
      }
      if (next !== 'active' || !stateRef.current.isAuthenticated) return;
      // Reconcile with the keychain FIRST, keeping whichever pair is newer (the
      // later access-token expiry; a pair is issued together). The background
      // geofence task may have rotated the keychain past us: adopt it. Or our
      // own rotation's keychain write failed (phone locked): keep memory, and
      // re-save it, never fall back to the older copy. Refresh is null for
      // biometric users → no-op. The doRefresh keychain-retry safeguard still
      // covers a skipped reconcile.
      try {
        const { access, refresh } = await readTokenForBg();
        const mem = stateRef.current;
        if (access && refresh && (access !== mem.accessToken || refresh !== mem.refreshToken)) {
          if (accessExp(access) > accessExp(mem.accessToken)) {
            const reconciled = { ...mem, accessToken: access, refreshToken: refresh };
            stateRef.current = reconciled; // sync so the check below sees it
            setState(reconciled);
          } else if (mem.accessToken && mem.refreshToken) {
            setTokens(mem.accessToken, mem.refreshToken).catch(() => {});
          }
        }
      } catch {
        /* best-effort; the doRefresh safeguard protects correctness */
      }
      if (accessExp(stateRef.current.accessToken) - RESUME_REFRESH_SKEW_SECONDS <= Date.now() / 1000) {
        refreshAuthToken().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [bootstrapAuth]);

  // Fetch households when authenticated
  useEffect(() => {
    if (state.isAuthenticated && state.households.length === 0) {
      fetchHouseholds().then((households) => {
        // Auto-select first household if none is active
        if (households.length > 0 && !state.activeHouseholdId) {
          setActiveHousehold(households[0].id);
        }
      });
    }
  }, [state.isAuthenticated, state.households.length, state.activeHouseholdId, fetchHouseholds, setActiveHousehold]);

  // Device capability is constant for the app session.
  const biometricAvailable = useMemo(() => biometricCapable(), []);

  const value = useMemo(
    () => ({
      state,
      login,
      loginWithCode,
      register,
      changePassword,
      hasTempPassword,
      logout,
      deleteAccount,
      refreshAccessToken,
      updateUser,
      bootstrapAuth,
      fetchHouseholds,
      setActiveHousehold,
      switchHousehold,
      unlockWithBiometrics,
      setBiometricEnabled,
      setBackgroundPresence,
      biometricAvailable,
    }),
    [bootstrapAuth, updateUser, changePassword, hasTempPassword, deleteAccount, fetchHouseholds, login, loginWithCode, logout, refreshAccessToken, register, setActiveHousehold, switchHousehold, unlockWithBiometrics, setBiometricEnabled, setBackgroundPresence, biometricAvailable, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
};
