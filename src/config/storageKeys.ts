/**
 * Centralized storage key constants.
 *
 * All AsyncStorage and SecureStore keys in one place to avoid
 * duplication and ensure consistent naming.
 */

// ── AsyncStorage keys ────────────────────────────────────────────────────

/**
 * Legacy JWT token keys. Tokens now live in the OS keychain (see
 * services/tokenStorage.ts); these remain only so older AsyncStorage-stored
 * tokens can be migrated into the keychain on first launch after upgrade.
 */
export const ACCESS_TOKEN_KEY = '@jarvis/access_token';
export const REFRESH_TOKEN_KEY = '@jarvis/refresh_token';
/** Serialized user object */
export const USER_KEY = '@jarvis/user';
/** Active household ID */
export const ACTIVE_HOUSEHOLD_KEY = '@jarvis/active_household_id';

/** Cached service config (auth, CC, notifications URLs) */
export const SERVICE_CONFIG_KEY = '@jarvis/service_config';
/** Manual config service URL override */
export const MANUAL_CONFIG_URL_KEY = '@jarvis/manual_config_url';

/**
 * Prefix for the Pantry store this device picked, per household (`${prefix}${householdId}`).
 * A view choice, never sent to the server as a setting (several pantries, decision 3).
 */
export const PANTRY_STORE_PICK_PREFIX = '@jarvis/pantry_store/';

/** Theme preference: 'light' | 'dark' | 'system' */
export const THEME_KEY = '@jarvis/theme';

/** Auto-play TTS responses: 'true' | 'false' */
export const AUTO_PLAY_TTS_KEY = '@jarvis/auto_play_tts';
/** Last voice node selected on the chat screen (restored on launch / quick-open) */
export const LAST_NODE_KEY = '@jarvis/last_node_id';
/**
 * A node that was just provisioned and is booting up. Serialized as
 * `{ nodeId, ts }`. While set, the chat screen polls for the node to come
 * online so it appears without an app restart. See PendingNodeContext.
 */
export const PENDING_NODE_KEY = '@jarvis/pending_node';
/** Push notifications enabled: 'true' | 'false' */
export const PUSH_NOTIFICATIONS_KEY = '@jarvis/push_notifications_enabled';
/**
 * Biometric login opt-in: 'true' | 'false'. Stores ONLY the boolean preference,
 * never any token/secret. When 'true', tokenStorage gates the refresh token
 * behind the OS keychain's biometric access control. Not preserved across
 * logout (the token is wiped anyway), so it's re-chosen on each login.
 */
export const BIOMETRIC_LOGIN_ENABLED_KEY = '@jarvis/biometric_login_enabled';
/**
 * 'true' while the session was opened with an admin-issued temporary password
 * and the user hasn't set a real one yet. Mirrors the server's
 * users.must_change_password. Gates the whole app behind
 * ForcePasswordChangeScreen (see RootNavigator); restored on cold boot,
 * cleared by change-password and by clearUserData on logout.
 */
export const MUST_CHANGE_PASSWORD_KEY = '@jarvis/must_change_password';

/**
 * The config service URL the stored session was issued by. The app restores (or
 * biometric-unlocks) the stored tokens only while it is pointed at that same server, so a
 * changed server address never receives them. Cleared by clearUserData on logout.
 */
export const SESSION_SERVER_KEY = '@jarvis/session_server';

/**
 * On-device home geofence for presence detection. Serialized as
 * `{ latitude, longitude, radiusMeters, enabled }`. The PRECISE coordinate is
 * deliberately stored ONLY here (never sent to the server) — the phone computes
 * home/away locally and reports just that binary state to command-center. See
 * services/presenceService.ts.
 */
export const HOME_GEOFENCE_KEY = '@jarvis/home_geofence';
/**
 * The last presence state reported to the server, keyed by household. Serialized
 * as `{ [householdId]: 'home' | 'away' }`. Lets presenceService report only on a
 * *change* of state instead of on every foreground/sample, so a phone sitting at
 * home doesn't re-POST on every app resume.
 */
export const PRESENCE_LAST_STATE_KEY = '@jarvis/presence_last_state';
/**
 * Background presence opt-in (Phase 3): 'true' when the user has granted
 * Always-location and turned on true OS geofencing (enter/exit reported even
 * when the app is backgrounded/terminated). DISTINCT from the foreground
 * `HomeGeofence.enabled` flag — a foreground-only presence user must NOT have
 * their keychain tokens downgraded to background-readable. tokenStorage reads
 * this key to decide keychain accessibility (see `computeAccessibility`), and
 * backgroundPresenceTask gates start/re-arm on it.
 */
export const BG_PRESENCE_ENABLED_KEY = '@jarvis/bg_presence_enabled';
/**
 * Opt-in for local "you arrived / you left" notifications on a presence change
 * (fired from the geofence task + foreground sample). Separate from the
 * detection toggles — a user can detect presence without being notified.
 */
export const PRESENCE_NOTIFY_ENABLED_KEY = '@jarvis/presence_notify_enabled';
/**
 * Deferred presence edges (Phase 3). An ordered, coalesced log of
 * `{ state, ts, householdId, userId, name? }` enqueued when the background
 * geofence task can't report (no usable token while locked, offline). Flushed
 * on the next foreground via the normal authed path. Bounded + stale-dropped.
 */
export const PRESENCE_PENDING_QUEUE_KEY = '@jarvis/presence_pending_queue';

// Routines are server-owned (command-center) — no local routine storage keys.
/** What Home opens to on this device: 'chat' (default) | 'boards' (BOARDS.md Q9) */
export const HOME_OPENS_TO_KEY = '@jarvis/home_opens_to';
