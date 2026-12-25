/**
 * QR sign-in links (SIMPLE-SETUP N2): `jarvis://signin?server=<config URL>&code=<code>`.
 * `server` is left out behind a tunnel or proxy whose Host names no port; the phone then
 * redeems the code on the server it already knows.
 *
 * The web app's Say hi step shows the link as a QR code. The phone gets it two ways, both
 * ending on the QrSignIn screen: the OS camera opens the link (App.tsx's DeepLinkManager), or
 * the Welcome screen's own scanner reads it.
 *
 * Pointing the app at `server` (ConfigContext.setManualUrl) remounts the whole app, so the
 * link waits here, at module level, until the QrSignIn screen redeems it. The code is one
 * use: once handed out it is remembered and ignored if the same link arrives again (a cold
 * start's getInitialURL answers the same link after every remount). Never log the code.
 */

export interface SigninLink {
  /** The config service URL, without trailing slashes; null when the link left it out. */
  server: string | null;
  code: string;
}

export interface PendingSignin extends SigninLink {
  /** The app was already pointed at `server` for this link; don't do it twice. */
  pointed: boolean;
}

const decode = (value: string): string | null => {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return null;
  }
};

/** The sign-in link in `url`, or null if it isn't one (or it names a server that isn't http(s)). */
export function parseSigninUrl(url: string | null | undefined): SigninLink | null {
  if (!url) return null;
  const match = url.match(/^jarvis:\/\/signin\/?\?(.*)$/i);
  if (!match) return null;

  const params: Record<string, string> = {};
  for (const part of match[1].split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const value = decode(part.slice(eq + 1));
    if (value !== null) params[part.slice(0, eq)] = value;
  }

  const server = (params.server ?? '').trim().replace(/\/+$/, '');
  const code = (params.code ?? '').trim();
  if (!code) return null;
  if (!server) return { server: null, code };
  if (!/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(server)) return null;
  return { server, code };
}

const normalize = (url: string) => url.trim().replace(/\/+$/, '').toLowerCase();

/** Whether two server URLs name the same server. */
export const sameServer = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && normalize(a) === normalize(b);

let pending: PendingSignin | null = null;
const usedCodes = new Set<string>();

/** Hold a link for the QrSignIn screen. False if its code was already handed out. */
export function setPendingSignin(link: SigninLink): boolean {
  if (usedCodes.has(link.code)) return false;
  if (pending && pending.code === link.code && (pending.server === link.server || sameServer(pending.server, link.server))) return true;
  pending = { ...link, pointed: false };
  return true;
}

export const peekPendingSignin = (): PendingSignin | null => pending;

export function markSigninPointed(): void {
  if (pending) pending = { ...pending, pointed: true };
}

/** Hand the pending link out, once. */
export function takePendingSignin(): PendingSignin | null {
  const taken = pending;
  pending = null;
  if (taken) usedCodes.add(taken.code);
  return taken;
}

/** Drop the pending link (and forget used codes: tests only). */
export function clearPendingSignin(): void {
  pending = null;
  usedCodes.clear();
}

/**
 * What App.tsx does with a pending link: wait (auth still loading or navigation not ready),
 * tell a signed-in person to sign out first, or open the QrSignIn screen.
 */
export function signinLinkAction(state: {
  isLoading: boolean;
  isAuthenticated: boolean;
  navReady: boolean;
}): 'none' | 'wait' | 'signed-in' | 'open' {
  if (!pending) return 'none';
  if (state.isLoading) return 'wait';
  if (state.isAuthenticated) return 'signed-in';
  return state.navReady ? 'open' : 'wait';
}
