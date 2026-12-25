import {
  clearPendingSignin,
  markSigninPointed,
  parseSigninUrl,
  peekPendingSignin,
  sameServer,
  setPendingSignin,
  signinLinkAction,
  takePendingSignin,
} from '../../src/utils/signinLink';

describe('parseSigninUrl', () => {
  it('reads the server and code from a sign-in link', () => {
    expect(parseSigninUrl('jarvis://signin?server=http%3A%2F%2F192.168.1.20%3A7700&code=ABCD1234')).toEqual({
      server: 'http://192.168.1.20:7700',
      code: 'ABCD1234',
    });
  });

  it('accepts an unencoded server and drops trailing slashes', () => {
    expect(parseSigninUrl('jarvis://signin?server=https://jarvis.example.com/&code=xyz')).toEqual({
      server: 'https://jarvis.example.com',
      code: 'xyz',
    });
  });

  it('accepts the host in any case', () => {
    expect(parseSigninUrl('JARVIS://SignIn?server=http://h:7700&code=c')).toEqual({
      server: 'http://h:7700',
      code: 'c',
    });
  });

  it('accepts a link with no server (behind a tunnel or proxy): the phone uses the one it knows', () => {
    expect(parseSigninUrl('jarvis://signin?code=abc')).toEqual({ server: null, code: 'abc' });
    expect(parseSigninUrl('jarvis://signin?server=&code=abc')).toEqual({ server: null, code: 'abc' });
  });

  it.each([
    null,
    undefined,
    '',
    'not a url',
    'jarvis://auth-complete?code=abc',
    'com.jarvis.app://signin?server=http://h:7700&code=c',
    'https://example.com/signin?server=http://h:7700&code=c',
    'jarvis://signin?server=http://h:7700',
    'jarvis://signin?server=http://h:7700&code=',
    'jarvis://signin?server=javascript:alert(1)&code=abc',
    'jarvis://signin?server=file:///etc/passwd&code=abc',
    'jarvis://signin?server=h:7700&code=abc',
    'jarvis://signin?server=http://&code=abc',
    'jarvis://signin?server=http://h%20x:7700&code=abc',
  ])('rejects %p', (url) => {
    expect(parseSigninUrl(url)).toBeNull();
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
    setPendingSignin({ server: 'http://h:7700', code: 'one' });
    expect(peekPendingSignin()).toEqual({ server: 'http://h:7700', code: 'one', pointed: false });
    expect(takePendingSignin()?.code).toBe('one');
    expect(peekPendingSignin()).toBeNull();
    expect(takePendingSignin()).toBeNull();
  });

  it('ignores a code it already handed out (the same link opening the app again)', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'used' });
    takePendingSignin();
    expect(setPendingSignin({ server: 'http://h:7700', code: 'used' })).toBe(false);
    expect(peekPendingSignin()).toBeNull();
  });

  it('keeps the pointed mark when the same link arrives again', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'c' });
    markSigninPointed();
    setPendingSignin({ server: 'http://h:7700', code: 'c' });
    expect(peekPendingSignin()?.pointed).toBe(true);
  });

  it('a new code replaces the pending one', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'a' });
    markSigninPointed();
    setPendingSignin({ server: 'http://g:7700', code: 'b' });
    expect(peekPendingSignin()).toEqual({ server: 'http://g:7700', code: 'b', pointed: false });
  });
});

describe('signinLinkAction', () => {
  beforeEach(() => clearPendingSignin());
  const ready = { isLoading: false, isAuthenticated: false, navReady: true };

  it('does nothing without a pending link', () => {
    expect(signinLinkAction(ready)).toBe('none');
  });

  it('opens the sign-in screen when signed out and ready', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'c' });
    expect(signinLinkAction(ready)).toBe('open');
  });

  it('waits while auth loads or navigation is not ready', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'c' });
    expect(signinLinkAction({ ...ready, isLoading: true })).toBe('wait');
    expect(signinLinkAction({ ...ready, navReady: false })).toBe('wait');
  });

  it('tells a signed-in person instead of switching accounts', () => {
    setPendingSignin({ server: 'http://h:7700', code: 'c' });
    expect(signinLinkAction({ ...ready, isAuthenticated: true })).toBe('signed-in');
  });
});
