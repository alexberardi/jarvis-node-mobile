import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Shared sign-ins with Google, Microsoft and Spotify (jarvis-server docs/SIMPLE-SETUP.md S6 and N1,
 * `internal/modules/cc/account_signins.go`): each member signs in once per provider per
 * household, and every add-on that needs that provider uses the sign-in. jarvisd keeps the
 * tokens; the phone only lists them, starts a sign-in and signs out.
 */
export interface Account {
  /** "google" | "microsoft" | "spotify". */
  provider: string;
  /** "Google", "Microsoft", "Spotify". */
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
  /** Spotify (N11): a shared speaker can play as the home's sign-in. Missing on servers before jarvis-server #990. */
  home_account?: boolean;
  /** The caller's sign-in is the home's. */
  home?: boolean;
  /** The household has a home sign-in for this provider. */
  home_set?: boolean;
  /** Scopes the installed add-ons ask of this provider; empty when none needs it (no Email or Calendar add-on). */
  package_scopes?: { scope: string; package: string }[];
  /** The provider's app has no client secret (Spotify, PKCE). */
  public?: boolean;
}

const ccUrl = (): string => {
  const url = getCommandCenterUrl();
  if (!url) throw new Error('Command center service not available');
  return url;
};

const base = (hh: string): string => `${ccUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/accounts`;

/** The caller's sign-ins in this household, one row per provider. */
export const listAccounts = async (hh: string): Promise<Account[]> =>
  (await apiClient.get<{ accounts: Account[] }>(base(hh))).data.accounts ?? [];

/**
 * Starts a sign-in and returns the provider's page to open. `app: true` makes jarvisd's callback
 * end on jarvis://auth-complete?provider=<p>&confirm=<id>, which closes the in-app browser. The
 * callback stores nothing: the member must link it with confirmAccount within 5 minutes.
 */
export const startAccountSignIn = async (hh: string, provider: string): Promise<string> =>
  (await apiClient.post<{ authorize_url: string }>(`${base(hh)}/${encodeURIComponent(provider)}/sign-in`, { app: true }))
    .data.authorize_url;

/** Signs the caller out of the provider in this household (jarvisd tells the provider too). */
export const signOutAccount = async (hh: string, provider: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(provider)}`);
};

/** Makes the caller's own sign-in the home's (on), or leaves the home with none. Admins only (409 when not signed in). */
export const setAccountHome = async (hh: string, provider: string, on: boolean): Promise<void> => {
  const url = `${base(hh)}/${encodeURIComponent(provider)}/home`;
  await (on ? apiClient.put(url) : apiClient.delete(url));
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
