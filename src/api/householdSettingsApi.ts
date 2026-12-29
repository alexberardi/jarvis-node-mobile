/**
 * Household-scoped feature settings (jarvis-command-center).
 *
 * Talks to CC's `/api/v0/mobile/household/{id}/settings*` endpoints, which are
 * authorized by the caller's role IN the household (admin to write) — NOT a
 * global superuser like the raw `/settings/*` router. Powers the toggles on the
 * Household Settings screen. The JWT is attached automatically by apiClient.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';
import type { ChecklistState } from '../utils/checklist';

/** The household-controllable settings the backend allowlists. */
export interface HouseholdSettings {
  /** Master toggle for web search (quick_search + deep_research). Default off. */
  'web_search.enabled': boolean;
  /**
   * Whether this household uses the Pantry (package store + Forge test
   * installs). Default off: turning it on means the app, the household's nodes
   * and the server contact the Pantry, which sees their IP address and what is
   * browsed/installed. ABSENT on the legacy Python stack, which has no such
   * gate — the app then treats the Pantry as on (see `pantryEnabledFromSettings`).
   */
  'pantry.enabled'?: boolean;
  /**
   * The household's Pantry stores, `[{id, url, name}]`, first = default (jarvisd, several
   * pantries). Read-only here: a superuser edits it in the admin. ABSENT on older servers.
   */
  'pantry.stores'?: unknown;
  /**
   * Watches: household members may ask Jarvis to watch a web page, a search
   * or a signal and get told when it changes. Default off; household admin only to
   * write (members get a 403). ABSENT on a server that doesn't know it — the
   * app then hides the switch.
   */
  'watches.enabled'?: boolean;
  /**
   * Errand autonomy: household rules (signal/automation reactions) may start
   * and run background errands without a tap — no one confirms first. Default off; household admin only to
   * write (members get a 403). ABSENT on a server that doesn't know it — the
   * app then hides the switch.
   */
  'errands.autonomous_enabled'?: boolean;
  /**
   * House rules on jarvisd (Your home): goals Jarvis works on over days, suggested actions,
   * standing tasks (a repeating errand approved once) and Jarvis's own browser. Household
   * admin only to write. ABSENT on a server that doesn't know one: the app hides its switch.
   */
  'goals.enabled'?: boolean;
  'proposals.enabled'?: boolean;
  'errands.standing_tasks'?: boolean;
  'browser.enabled'?: boolean;
  /** What auto-review checks Jarvis's own actions against (free text, house rules' Advanced). */
  'autonomy.instructions'?: string;
  /**
   * Let research fall back to an outside page reader (r.jina.ai) when a page can't be fetched
   * directly, which tells it what pages are read. Default off; Privacy's Advanced.
   */
  'web_scraping.allow_external'?: boolean;
  /**
   * Where the household is, as a free-text locality ("Springfield, IL 62704").
   * Biases business lookups so a phone call reaches the nearby branch —
   * a search for "Tony's Pizzeria" once resolved to Maryland for a New
   * Jersey household. Deliberately NOT a street address.
   */
  'household.location': string;
  /**
   * The household's speaking-voice persona — free text that shapes how Jarvis
   * TALKS (tone, warmth, wit), never what it can do. The backend fences it into
   * a <personality> block walled off from tool-calling and safety. Defaults to a
   * warm, folksy voice; length-capped (see PersonaPresets.max_chars). Empty
   * clears the voice layer back to the plain assistant.
   */
  'persona.household_prompt': string;
  /**
   * Master memory toggle (D19): remember/forget/recall tools AND learning from
   * voice. Default on.
   */
  'memory.enabled': boolean;
  /**
   * Learn from voice (D19): log transcripts of turns from a confidently
   * identified speaker and extract memories from them. Default on; only has an
   * effect while `memory.enabled` and speaker recognition are on. The
   * household's opt-out of learning without losing remember/recall.
   */
  'memory.extraction_enabled': boolean;
  /**
   * The household's IANA time zone (jarvisd only). `""` = automatic: the zone
   * the household's most recently seen node reports. ABSENT on a server that
   * doesn't support it (the legacy Python stack) — the app then hides the
   * Time zone row. The server rejects unknown zones with a 400 `detail`.
   */
  'household.timezone'?: string;
  /**
   * The household's own Twilio account (AD6), used for the phone calls the
   * assistant places. Write-only: the server answers `"********"` once the
   * SID / auth token are set and `null` when they are not — the values are
   * never read back. Each key reads the household's OWN row only (never the
   * install's default account). PUT `""` (or `null`) clears one.
   */
  'phone.twilio_account_sid': string | null;
  'phone.twilio_auth_token': string | null;
  /** The Twilio number calls are placed from, E.164 (`+15551234567`); not secret. */
  'phone.twilio_from_number': string | null;
  /**
   * The household's TURN server for live camera view away from home (jarvis-server
   * camera-webrtc D3, W8): a turn:/turns: URL, not secret. With the shared secret (TURN REST,
   * coturn's static-auth-secret) every live view gets its own login that expires; the username
   * and password are for TURN servers without one. The secret and password read back as
   * `"********"` once set, `null` when not. ABSENT on servers without the setting.
   */
  'cameras.turn_url'?: string | null;
  'cameras.turn_secret'?: string | null;
  'cameras.turn_username'?: string | null;
  'cameras.turn_credential'?: string | null;
}

/** The TURN keys, cleared together by Remove. */
export const TURN_KEYS = [
  'cameras.turn_url',
  'cameras.turn_secret',
  'cameras.turn_username',
  'cameras.turn_credential',
] as const;

/** The three Twilio keys, which only work as a set (one account). */
export const TWILIO_KEYS = [
  'phone.twilio_account_sid',
  'phone.twilio_auth_token',
  'phone.twilio_from_number',
] as const;

/** What a secret household setting reads back as once it is set. */
export const MASKED_SECRET = '********';

/**
 * E.164, exactly as the server checks the from number
 * (jarvisd `internal/modules/cc/household_settings.go`).
 */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/**
 * The user-facing message from a failed household-settings write: the server's
 * `detail` string, a FastAPI-style 422 `detail: [{msg}]`, or CC's validation
 * envelope `{message, details: [...]}`. Falls back to `fallback`.
 */
export const settingErrorMessage = (error: unknown, fallback: string): string => {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  if (typeof data === 'string' && data.trim()) return data;
  const obj = (data ?? {}) as { detail?: unknown; message?: unknown; details?: unknown };
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail;
  if (Array.isArray(obj.detail)) {
    const msg = obj.detail
      .map((d) => (d as { msg?: unknown })?.msg)
      .find((m) => typeof m === 'string' && m.trim());
    if (typeof msg === 'string') return msg;
  }
  if (Array.isArray(obj.details)) {
    const first = obj.details.find((d) => typeof d === 'string' && d.trim());
    if (typeof first === 'string') return first;
  }
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message;
  return fallback;
};

/**
 * apiErrorMessage is a failed request's message for the user: the server's detail when it sent
 * one (e.g. jarvisd's 409 "Weather is already installed from Workshop"), else the error's own
 * message, else `fallback`.
 */
export const apiErrorMessage = (error: unknown, fallback: string): string =>
  settingErrorMessage(error, error instanceof Error && error.message ? error.message : fallback);

/**
 * Whether the Pantry is on for a household, from its settings. A server that
 * doesn't know the key (the legacy Python stack) never gated the Pantry, so an
 * absent key means on — legacy behaviour is unchanged.
 */
export const pantryEnabledFromSettings = (settings: Partial<HouseholdSettings>): boolean =>
  'pantry.enabled' in settings ? settings['pantry.enabled'] === true : true;

/**
 * True for the server's refusal to start a package install / Forge test install
 * because the household's Pantry is off: a 403 whose JSON carries
 * `code: "pantry_disabled"`.
 */
export const isPantryDisabledError = (error: unknown): boolean => {
  const res = (error as { response?: { status?: number; data?: unknown } })?.response;
  if (res?.status !== 403) return false;
  const data = res.data as { code?: unknown } | null | undefined;
  return typeof data === 'object' && data !== null && data.code === 'pantry_disabled';
};

/** Values the allowlisted settings can hold. */
export type HouseholdSettingValue = HouseholdSettings[keyof HouseholdSettings];

const base = (householdId: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${householdId}/settings`;

/** Fetch the household-controllable settings + their current values. */
export const getHouseholdSettings = async (
  householdId: string,
): Promise<HouseholdSettings> => {
  const res = await apiClient.get<{ household_id: string; settings: HouseholdSettings }>(
    base(householdId),
  );
  return res.data.settings;
};

/** Set one household-controllable setting (requires household admin). */
export const setHouseholdSetting = async <K extends keyof HouseholdSettings>(
  householdId: string,
  key: K,
  value: HouseholdSettings[K],
): Promise<void> => {
  await apiClient.put(`${base(householdId)}/${key}`, { value });
};

/** A tappable starter voice for the persona editor. */
export interface PersonaPreset {
  /** Stable id (e.g. "warm_folksy"). */
  id: string;
  /** Chip label (e.g. "Warm & folksy"). */
  label: string;
  /** The persona text this preset loads into the editor. */
  text: string;
}

/** Starter presets + the default, for the persona editor chips. */
export interface PersonaPresets {
  presets: PersonaPreset[];
  /** Which preset is "the default" — re-loading it is the reset affordance. */
  default_preset_id: string;
  /** The default persona text (the setting's default). */
  default_text: string;
  /** Max characters the persona box accepts. */
  max_chars: number;
}

/**
 * Fetch the starter persona presets for the mobile chips. Any household member
 * may read. The editor loads a preset's `text` into the box on tap; the user
 * tweaks and saves. Best-effort: if this fails the box still works, just without
 * chips.
 */
export const getPersonaPresets = async (
  householdId: string,
): Promise<PersonaPresets> => {
  const res = await apiClient.get<PersonaPresets>(
    `${getCommandCenterUrl()}/api/v0/mobile/household/${householdId}/persona/presets`,
  );
  return res.data;
};

/** Where a household's effective time zone came from. */
export type HouseholdTimezoneSource = 'setting' | 'node' | 'default';

/** `GET .../timezone` (jarvisd only; 404 on the legacy stack). */
export interface HouseholdTimezoneInfo {
  household_id: string;
  /** The zone in effect ("" = none known; the server then uses UTC). */
  timezone: string;
  source: HouseholdTimezoneSource;
  /** The zone the household's most recently seen node reported ("" = none). */
  node_timezone: string;
}

/**
 * The household's effective time zone and the node-derived one (what
 * "Automatic" resolves to). Any member may read.
 */
export const getHouseholdTimezone = async (
  householdId: string,
): Promise<HouseholdTimezoneInfo> => {
  const res = await apiClient.get<HouseholdTimezoneInfo>(
    `${getCommandCenterUrl()}/api/v0/mobile/household/${householdId}/timezone`,
  );
  return res.data;
};

/** The member's setup checklist as jarvisd keeps it (GET …/setup-checklist, SETUP-PARITY item 5): ids and states, no words. */
export const getSetupChecklist = async (householdId: string): Promise<ChecklistState> =>
  (await apiClient.get<ChecklistState>(`${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(householdId)}/setup-checklist`)).data;
