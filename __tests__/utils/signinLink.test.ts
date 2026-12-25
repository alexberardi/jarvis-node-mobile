import {
  clearPendingSignin,
  parseSigninUrl,
  peekPendingSignin,
  sameServer,
  serverHost,
  setPendingSignin,
  signinLinkAction,
  takePendingSignin,
} from '../../src/utils/signinLink';

// Codes the way jarvis-server mints them: 32 random bytes, base64url (43 characters).
const CODE = 'Q2hvb3NlIGEgY29kZSBsaWtlIHRoaXMgb25lXzEyMzQ';
const CODE2 = 'b3RoZXItY29kZS1vdGhlci1jb2RlLW90aGVyLWNvZGU';

describe('parseSigninUrl', () => {
  it('reads the server and code from a sign-in link', () => {
    expect(parseSigninUrl(`jarvis://signin?server=http%3A%2F%2F192.168.1.20%3A7700&code=${CODE}`)).toEqual({
      server: 'http://192.168.1.20:7700',
      code: CODE,
    });
  });

  it('accepts an unencoded server and drops trailing slashes', () => {
    expect(parseSigninUrl(`jarvis://signin?server=https://jarvis.example.com/&code=${CODE}`)).toEqual({
      server: 'https://jarvis.example.com',
      code: CODE,
    });
  });

  it('accepts the host in any case', () => {
    expect(parseSigninUrl(`JARVIS://SignIn?server=http://h:7700&code=${CODE}`)).toEqual({
      server: 'http://h:7700',
      code: CODE,
    });
  });

  it('accepts a link with no server (behind a tunnel or proxy): the phone uses the one it knows', () => {
    expect(parseSigninUrl(`jarvis://signin?code=${CODE}`)).toEqual({ server: null, code: CODE });
    expect(parseSigninUrl(`jarvis://signin?server=&code=${CODE}`)).toEqual({ server: null, code: CODE });
  });

  it('accepts a code of 20 to 128 URL-safe characters', () => {
    expect(parseSigninUrl(`jarvis://signin?code=${'a'.repeat(20)}`)?.code).toBe('a'.repeat(20));
    expect(parseSigninUrl(`jarvis://signin?code=${'A-_9'.repeat(32)}`)?.code).toBe('A-_9'.repeat(32));
  });

  it.each([
    null,
    undefined,
    '',
    'not a url',
    `jarvis://auth-complete?code=${CODE}`,
    `com.jarvis.app://signin?server=http://h:7700&code=${CODE}`,
    `https://example.com/signin?server=http://h:7700&code=${CODE}`,
    'jarvis://signin?server=http://h:7700',
    'jarvis://signin?server=http://h:7700&code=',
    `jarvis://signin?server=javascript:alert(1)&code=${CODE}`,
    `jarvis://signin?server=file:///etc/passwd&code=${CODE}`,
    `jarvis://signin?server=h:7700&code=${CODE}`,
    `jarvis://signin?server=http://&code=${CODE}`,
    `jarvis://signin?server=http://h%20x:7700&code=${CODE}`,
    // Codes: too short, too long, or not URL-safe.
    'jarvis://signin?code=abc',
    `jarvis://signin?code=${'a'.repeat(19)}`,
    `jarvis://signin?code=${'a'.repeat(129)}`,
    `jarvis://signin?code=${CODE}%2B`,
    `jarvis://signin?code=${CODE.slice(0, 30)}.${CODE.slice(30)}`,
    `jarvis://signin?code=${CODE}%0A`,
  ])('rejects %p', (url) => {
    expect(parseSigninUrl(url)).toBeNull();
  });

  it.each([
    // User info: the host a person reads first is not the host the phone would call.
    'https://jarvis.local:7700@evil.example',
    'http://user:pw@evil.example',
    'http://user@evil.example:7700',
    // Backslashes, which some URL parsers read as a path and others as part of the host.
    'https://evil.example/\\@x',
    'https://evil.example\\jarvis.local',
    // Queries and fragments have no place in a server address.
    'http://h:7700/?x=@evil.example',
    'http://h:7700#@evil.example',
  ])('rejects the server %p', (server) => {
    expect(parseSigninUrl(`jarvis://signin?server=${encodeURIComponent(server)}&code=${CODE}`)).toBeNull();
  });
});

describe('serverHost', () => {
  it('names the host and port of a plain http(s) address', () => {
    expect(serverHost('http://192.168.1.20:7700')).toBe('192.168.1.20:7700');
    expect(serverHost('https://Jarvis.Example.com/base')).toBe('jarvis.example.com');
    expect(serverHost('http://[::1]:7700')).toBe('[::1]:7700');
  });

  it.each([
    'https://jarvis.local:7700@evil.example',
    'http://user:pw@evil.example',
    'https://evil.example/\\@x',
    'ftp://h',
    'http://',
  ])('is null for %p', (server) => {
    expect(serverHost(server)).toBeNull();
  });
});

describe('sameServer', () => {
  it('ignores case and trailing slashes', () => {
    expect(sameServer('HTTP://H:7700/', 'http://h:7700')).toBe(true);
    expect(sameServer('http://h:7700', 'http://h:7701')).toBe(false);
    expect(sameServer('http://h:7700', null)).toBe(false);
  });
});

describe('pending sign-in', () => {
  beforeEach(() => clearPendingSignin());

  it('hands the code out once', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    expect(peekPendingSignin()).toEqual({ server: 'http://h:7700', code: CODE });
    expect(takePendingSignin()?.code).toBe(CODE);
    expect(peekPendingSignin()).toBeNull();
    expect(takePendingSignin()).toBeNull();
  });

  it('ignores a code it already handed out (the same link opening the app again)', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    takePendingSignin();
    expect(setPendingSignin({ server: 'http://h:7700', code: CODE })).toBe(false);
    expect(peekPendingSignin()).toBeNull();
  });

  it('a new code replaces the pending one', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    setPendingSignin({ server: 'http://g:7700', code: CODE2 });
    expect(peekPendingSignin()).toEqual({ server: 'http://g:7700', code: CODE2 });
  });
});

describe('signinLinkAction', () => {
  beforeEach(() => clearPendingSignin());
  const ready = { isLoading: false, isAuthenticated: false, hasStoredSession: false, navReady: true };

  it('does nothing without a pending link', () => {
    expect(signinLinkAction(ready)).toBe('none');
  });

  it('opens the sign-in screen when signed out and ready', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    expect(signinLinkAction(ready)).toBe('open');
  });

  it('waits while auth loads or navigation is not ready', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    expect(signinLinkAction({ ...ready, isLoading: true })).toBe('wait');
    expect(signinLinkAction({ ...ready, navReady: false })).toBe('wait');
  });

  it('tells a signed-in person instead of switching accounts', () => {
    setPendingSignin({ server: 'http://h:7700', code: CODE });
    expect(signinLinkAction({ ...ready, isAuthenticated: true, hasStoredSession: true })).toBe('signed-in');
  });

  it('counts a session still in the keychain (biometric unlock cancelled) as signed in', () => {
    setPendingSignin({ server: 'http://evil.example:7700', code: CODE });
    expect(signinLinkAction({ ...ready, hasStoredSession: true })).toBe('signed-in');
  });
});
