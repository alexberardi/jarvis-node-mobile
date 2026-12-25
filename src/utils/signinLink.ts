/**
 * QR sign-in links (SIMPLE-SETUP N2): `jarvis://signin?server=<config URL>&code=<code>`.
 * `server` is left out behind a tunnel or proxy whose Host names no port; the phone then
 * redeems the code on the server it already knows.
 *
 * The web app's Say hi step shows the link as a QR code. The phone gets it two ways, both
 * ending on the QrSignIn screen: the OS camera opens the link (App.tsx's DeepLinkManager), or
 * the Welcome screen's own scanner reads it.
 *
 * The link is untrusted input (anyone can print a QR code), so the server must be a plain
 * http(s) address and the code a server-minted token. The phone redeems the code on the
 * link's server before pointing itself there (QrSignIn), and a phone that holds a session
 * refuses links altogether (signinLinkAction). The code is one use: once handed out it is
 * remembered and ignored if the same link arrives again (a cold start's getInitialURL answers
 * the same link after every remount). Never log the code.
 */

export interface SigninLink {
  /** The config service URL, without trailing slashes; null when the link left it out. */
  server: string | null;
  code: string;
}

const decode = (value: string): string | null => {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return null;
  }
};

// A server-minted one-use code (jarvis-server mints 32 random bytes, base64url).
const CODE = /^[A-Za-z0-9_-]{20,128}$/;

// scheme://host[:port][/path]: a DNS name, IPv4 or bracketed IPv6 host, no user info.
const SERVER = /^https?:\/\/([a-z0-9.-]+|\[[0-9a-f:.]+\])(:\d{1,5})?(\/[A-Za-z0-9._~%!$&'()*+,;=:-]*)*$/i;

/**
 * The host of a server URL a link may point the phone at (`jarvis.local:7700`), or null
 * if it isn't a plain http(s) address. Checked twice on purpose: React Native's URL class
 * reads the parts with regexes (`https://evil.example/\@x` gives hostname `x`), so the
 * string itself must also pass a strict pattern with no `@`, `\`, query or fragment.
 */
export function serverHost(server: string): string | null {
  if (!SERVER.test(server)) return null;
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || !url.host) return null;
  return url.host.toLowerCase();
}

/** The sign-in link in `url`, or null if it isn't one (a bad code, or a server that isn't a plain http(s) address). */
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
  const code = params.code ?? '';
  if (!CODE.test(code)) return null;
  if (!server) return { server: null, code };
  if (!serverHost(server)) return null;
  return { server, code };
}

const normalize = (url: string) => url.trim().replace(/\/+$/, '').toLowerCase();

/** Whether two server URLs name the same server. */
export const sameServer = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && normalize(a) === normalize(b);

let pending: SigninLink | null = null;
const usedCodes = new Set<string>();

/** Hold a link for the QrSignIn screen. False if its code was already handed out. */
export function setPendingSignin(link: SigninLink): boolean {
  if (usedCodes.has(link.code)) return false;
  pending = { ...link };
  return true;
}

export const peekPendingSignin = (): SigninLink | null => pending;

/** Hand the pending link out, once. */
export function takePendingSignin(): SigninLink | null {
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
 * tell a signed-in person to sign out first, or open the QrSignIn screen. A session still in
 * the keychain (biometric unlock cancelled) counts as signed in: a link must never move a
 * phone whose stored tokens the next unlock would send to the new server.
 */
export function signinLinkAction(state: {
  isLoading: boolean;
  isAuthenticated: boolean;
  hasStoredSession: boolean;
  navReady: boolean;
}): 'none' | 'wait' | 'signed-in' | 'open' {
  if (!pending) return 'none';
  if (state.isLoading) return 'wait';
  if (state.isAuthenticated || state.hasStoredSession) return 'signed-in';
  return state.navReady ? 'open' : 'wait';
}
