/**
 * The quick-open deep links (src/navigation/deepLinks.ts) only reach the app if the OS
 * routes their scheme to it. iOS registers `com.jarvis.app` in CFBundleURLTypes; Android
 * needs an intent filter, since Expo registers only the package name as a scheme there.
 */
import appJson from '../../app.json';
import { parseQuickOpenUrl } from '../../src/navigation/deepLinks';

const SCHEME = 'com.jarvis.app';

type IntentFilter = {
  action?: string;
  category?: string[];
  data?: { scheme?: string; host?: string }[];
};

describe('quick-open URL scheme registration', () => {
  it('is the scheme deepLinks.ts parses', () => {
    expect(parseQuickOpenUrl(`${SCHEME}://chat`)).toBe('chat');
    expect(parseQuickOpenUrl(`${SCHEME}://stt`)).toBe('stt');
  });

  it('is registered on iOS', () => {
    const types = appJson.expo.ios.infoPlist.CFBundleURLTypes as { CFBundleURLSchemes: string[] }[];
    expect(types.flatMap((t) => t.CFBundleURLSchemes)).toContain(SCHEME);
  });

  it('is registered on Android as a browsable VIEW intent filter', () => {
    const filters = ((appJson.expo.android as { intentFilters?: IntentFilter[] }).intentFilters ?? []);
    const match = filters.find(
      (f) =>
        f.action === 'VIEW' &&
        (f.category ?? []).includes('BROWSABLE') &&
        (f.category ?? []).includes('DEFAULT') &&
        (f.data ?? []).some((d) => d.scheme === SCHEME && d.host === undefined),
    );
    expect(match).toBeDefined();
  });
});

// Google OAuth (Gmail, Google Calendar) redirects to `<GOOGLE_SCHEME>:/oauthredirect` (the
// commands' native_redirect_uri). The redirect has no host, so the Android filter must not
// name one, or openAuthSessionAsync never gets the app back.
const GOOGLE_SCHEME = 'com.googleusercontent.apps.683175564329-24fi9h6hck48hfrbjhb24vf12680e5ec';

describe('Google OAuth redirect scheme registration', () => {
  it('is registered on iOS', () => {
    const types = appJson.expo.ios.infoPlist.CFBundleURLTypes as { CFBundleURLSchemes: string[] }[];
    expect(types.flatMap((t) => t.CFBundleURLSchemes)).toContain(GOOGLE_SCHEME);
  });

  // Android merges every <data> of one filter: if any entry names a host, a URI must match a
  // host, so the hostless redirect needs a filter whose entries name none.
  it('is registered on Android as a browsable VIEW intent filter that declares no host', () => {
    const filters = ((appJson.expo.android as { intentFilters?: IntentFilter[] }).intentFilters ?? []);
    const match = filters.find(
      (f) =>
        f.action === 'VIEW' &&
        (f.category ?? []).includes('BROWSABLE') &&
        (f.category ?? []).includes('DEFAULT') &&
        (f.data ?? []).some((d) => d.scheme === GOOGLE_SCHEME) &&
        (f.data ?? []).every((d) => d.host === undefined),
    );
    expect(match).toBeDefined();
  });
});
