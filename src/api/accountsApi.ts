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
 * end on jarvis://auth-complete, which closes the in-app browser.
 */
export const startAccountSignIn = async (hh: string, provider: string): Promise<string> =>
  (await apiClient.post<{ authorize_url: string }>(`${base(hh)}/${encodeURIComponent(provider)}/sign-in`, { app: true }))
    .data.authorize_url;

/** Signs the caller out of the provider in this household (jarvisd tells the provider too). */
export const signOutAccount = async (hh: string, provider: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(provider)}`);
};
