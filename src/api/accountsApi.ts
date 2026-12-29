import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Shared sign-ins with Google and Microsoft (jarvis-server docs/SIMPLE-SETUP.md S6 and N1,
 * `internal/modules/cc/account_signins.go`): each member signs in once per provider per
 * household, and every add-on that needs that provider uses the sign-in. jarvisd keeps the
 * tokens; the phone only lists them, starts a sign-in and signs out.
 */
export interface Account {
  /** "google" | "microsoft". */
  provider: string;
  /** "Google", "Microsoft". */
  label: string;
  /** The provider's sign-in app is set up on this server (else signing in answers 409). */
  ready: boolean;
  signed_in: boolean;
  /** The address the member signed in with; "" when not signed in or unknown. */
  email: string;
  scopes: string[];
  /** An add-on wants more than the sign-in holds: sign in again to grant it. */
  needs_more: boolean;
  /** What a household's own sign-in app registers as its redirect (Advanced). */
  callback_url: string;
  /** Scopes the installed add-ons ask of this provider; empty when none needs it (no Email or Calendar add-on). */
  package_scopes?: { scope: string; package: string }[];
  /** The add-ons this sign-in serves ("Calendar"), or would serve before a sign-in (jarvis-server item 254). */
  used_for?: string[];
  /** Google: the Email add-on asks Gmail permissions, so Connect Gmail can ask them. */
  gmail_connectable?: boolean;
  /** Google: the sign-in holds every Gmail permission Email asks. */
  gmail_connected?: boolean;
}

const ccUrl = (): string => {
  const url = getCommandCenterUrl();
  if (!url) throw new Error('Command center service not available');
  return url;
};

const base = (hh: string): string => `${ccUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/accounts`;

/** usedFor is "Used for: Calendar, Email", the same words the web shows, or "" when no add-on uses it. */
export const usedFor = (a: Account): string => (a.used_for?.length ? `Used for: ${a.used_for.join(', ')}` : '');

// A granted scope in plain words, by a word in its name (Google's URLs, Microsoft's Mail.Read and the like).
const SCOPE_WORDS: [RegExp, string][] = [
  [/mail/i, 'email'],
  [/calendar/i, 'calendar'],
  [/contacts/i, 'contacts'],
  [/drive|files/i, 'files'],
  [/tasks/i, 'tasks'],
];
// Who signed in and a refresh token: every sign-in asks for these, so they say nothing.
const IDENTITY = new Set(['openid', 'email', 'profile', 'offline_access', 'user.read']);

/** plainScopes names what a sign-in lets add-ons use: "email, calendar", or "more" for a scope it doesn't know. */
export function plainScopes(scopes: string[]): string {
  const words = new Set<string>();
  let more = false;
  for (const s of scopes) {
    if (IDENTITY.has(s.toLowerCase()) || s.includes('/userinfo.')) continue;
    const w = SCOPE_WORDS.find(([re]) => re.test(s))?.[1];
    if (w) words.add(w);
    else more = true;
  }
  return [...words, ...(more ? ['more'] : [])].join(', ');
}

/** describeAccount is a sign-in's line on Accounts, word for word the web's (AccountsPage `describe`). */
export function describeAccount(a: Account): string {
  // Google and Microsoft sign in with Jarvis Automation's app; until it's approved there is nothing to press (S6).
  if (!a.ready && !a.signed_in) return `${a.label} sign-in is coming soon`;
  if (!a.signed_in) return ['Not signed in', usedFor(a)].filter(Boolean).join(' · ');
  const who = [a.email || 'Signed in', usedFor(a) || plainScopes(a.scopes)].filter(Boolean).join(' · ');
  return a.needs_more ? `${who} · an add-on needs more access` : who;
}

/** The caller's sign-ins in this household, one row per provider. */
export const listAccounts = async (hh: string): Promise<Account[]> =>
  (await apiClient.get<{ accounts: Account[] }>(base(hh))).data.accounts ?? [];

/**
 * Starts a sign-in and returns the provider's page to open. `app: true` makes jarvisd's callback
 * end on jarvis://auth-complete?provider=<p>&confirm=<id>, which closes the in-app browser. The
 * callback stores nothing: the member must link it with confirmAccount within 5 minutes.
 */
export const startAccountSignIn = async (hh: string, provider: string, pkg?: 'email'): Promise<string> =>
  (await apiClient.post<{ authorize_url: string }>(`${base(hh)}/${encodeURIComponent(provider)}/sign-in`, { app: true, ...(pkg ? { package: pkg } : {}) }))
    .data.authorize_url;

/** Signs the caller out of the provider in this household (jarvisd tells the provider too). */
export const signOutAccount = async (hh: string, provider: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(provider)}`);
};

/** A sign-in the provider finished, waiting for its member to link it (the callback stores nothing). */
export interface PendingAccount {
  provider: string;
  label: string;
  /** Who signed in at the provider. */
  email: string;
  /** The Jarvis user it would be linked to: the caller. */
  user: string;
  household: string;
}

const pending = (hh: string, confirm: string): string => `${base(hh)}/pending/${encodeURIComponent(confirm)}`;

export const getPendingAccount = async (hh: string, confirm: string): Promise<PendingAccount> =>
  (await apiClient.get<PendingAccount>(pending(hh, confirm))).data;

/** Links the pending sign-in to the caller. Asking first is the login-CSRF protection: never call it unasked. */
export const confirmAccount = async (hh: string, confirm: string): Promise<void> => {
  await apiClient.post(`${pending(hh, confirm)}/confirm`);
};

export const cancelAccount = async (hh: string, confirm: string): Promise<void> => {
  await apiClient.delete(pending(hh, confirm));
};

/** An address's mail servers (N9), as the web's `MailSettings`. `provider` names a one-sign-in card instead. */
export interface MailSettings {
  domain: string;
  found: boolean;
  provider: '' | 'google' | 'microsoft' | 'apple';
  provider_name: string;
  imap_host: string;
  imap_port: number;
  /** "ssl" | "starttls" */
  imap_security: string;
  smtp_host: string;
  smtp_port: number;
  smtp_security: string;
  needs_app_password: boolean;
  help_url: string;
}

/** Finds an address's mail servers; jarvisd asks Mozilla's list and the provider only with the domain. */
export const lookupMailSettings = async (hh: string, address: string): Promise<MailSettings> =>
  (await apiClient.get<MailSettings>(`${ccUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/mail-settings`, { params: { address } }))
    .data;

/**
 * Saves one half of the household's own sign-in app (accounts.<p>.client_id or .client_secret,
 * admin only) through the household settings API. Save the secret first: the client ID is what
 * makes the sign-in ready.
 */
export const setAccountApp = async (
  hh: string,
  provider: string,
  field: 'client_id' | 'client_secret',
  value: string,
): Promise<void> => {
  await apiClient.put(
    `${ccUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/settings/accounts.${encodeURIComponent(provider)}.${field}`,
    { value },
  );
};
