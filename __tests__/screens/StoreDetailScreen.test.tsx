import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import StoreDetailScreen from '../../src/screens/Store/StoreDetailScreen';
import { HelpProvider } from '../../src/components/HelpProvider';
import { lightTheme } from '../../src/theme';
import type { PackageDetail, PackageDownloadInfo } from '../../src/types/Package';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: { commandName: 'mpv-play' } }),
}));

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      isAuthenticated: true,
      accessToken: 'mock-token',
      activeHouseholdId: 'h1',
      households: [{ id: 'h1', name: 'Home', role: 'admin' }],
    },
  }),
}));

jest.mock('../../src/config/serviceConfig', () => ({
  getServiceConfig: () => ({ commandCenterUrl: 'https://cc.test' }),
}));

const mockGetPackageDetail = jest.fn();
const mockGetDownloadInfo = jest.fn();

jest.mock('../../src/api/pantryApi', () => ({
  getPackageDetail: (...args: unknown[]) => mockGetPackageDetail(...args),
  getDownloadInfo: (...args: unknown[]) => mockGetDownloadInfo(...args),
}));

const mockRequestInstall = jest.fn();
const mockRequestCCInstall = jest.fn();

jest.mock('../../src/api/packageInstallApi', () => ({
  requestInstall: (...args: unknown[]) => mockRequestInstall(...args),
  requestCCInstall: (...args: unknown[]) => mockRequestCCInstall(...args),
}));

const mockFetchNodeTools = jest.fn();

jest.mock('../../src/api/chatApi', () => ({
  fetchNodeTools: (...args: unknown[]) => mockFetchNodeTools(...args),
}));

const mockApiClientGet = jest.fn();

jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockApiClientGet(...args) },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>
    <HelpProvider>{children}</HelpProvider>
  </PaperProvider>
);

const baseDetail: PackageDetail = {
  command_name: 'mpv-play',
  display_name: 'MPV Play',
  description: 'Play media via mpv',
  github_repo_url: 'https://github.com/example/mpv-play',
  author: { github: 'example', display_name: 'Example', avatar_url: '' },
  latest_version: '1.0.0',
  categories: ['media'],
  platforms: ['linux'],
  license: 'MIT',
  install_count: 5,
  danger_rating: 2,
  verified: true,
  icon_url: '',
  package_type: 'command',
  components: [
    { type: 'command', name: 'mpv-play', path: '.', description: 'Play media' },
  ],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  security_report: null,
  review_count: 0,
  avg_rating: null,
};

const promptProviderDetail: PackageDetail = {
  ...baseDetail,
  command_name: 'fancy-prompt',
  display_name: 'Fancy Prompt',
  components: [
    { type: 'prompt_provider', name: 'fancy-prompt', path: '.', description: 'A prompt' },
  ],
};

const makeDownloadInfo = (
  manifest: Record<string, unknown>,
  commandName = 'mpv-play',
): PackageDownloadInfo => ({
  command_name: commandName,
  github_repo_url: 'https://github.com/example/mpv-play',
  version: '1.0.0',
  git_tag: 'v1.0.0',
  manifest,
  danger_rating: 2,
  verified: true,
});

// Under parallel CI load the apt-consent paths through fireEvent → handleInstall
// → Alert.alert / fetchHouseholdNodes / requestInstall sometimes overrun the
// default 5 s per-test timeout, while locally each test finishes in <200 ms.
// Bump the file-level timeout so the slow tail doesn't time out — the fast
// path is unaffected.
jest.setTimeout(20000);

describe('StoreDetailScreen — apt consent UI', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockApiClientGet.mockResolvedValue({
      data: [{ node_id: 'n1', room: 'Kitchen', household_id: 'h1' }],
    });
    mockFetchNodeTools.mockResolvedValue({ client_tools: [] });
    mockRequestInstall.mockResolvedValue({
      id: 'req-1',
      status: 'pending',
      created_at: '2026-01-01T00:00:00Z',
    });
    mockRequestCCInstall.mockResolvedValue({
      id: 'cc-1',
      status: 'pending',
      created_at: '2026-01-01T00:00:00Z',
    });
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  const pressInstall = async (label: string) => {
    mockGetPackageDetail.mockResolvedValue(baseDetail);
    const result = render(<StoreDetailScreen />, { wrapper });
    // The button now says what it will do ("Install on Kitchen"); press it once the
    // node states have loaded and it's enabled.
    await waitFor(() => expect(result.getByTestId('package-install')).toBeEnabled());
    const button = result.getByTestId('package-install');
    void label;
    // The on-mount version-discovery effect (added in a83b975) toggles
    // nodesLoading true → false, and the Install button is disabled while
    // it's true. Under CI parallel load the effect occasionally hadn't
    // settled by the time we fired the press, so the button silently
    // swallowed it and handleInstall never ran. Flush pending React work
    // with an explicit act(async () => {}) so nodesLoading=false has
    // landed before the click.
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.press(button);
    return result;
  };

  // CI gives the install handler very little headroom under parallel load —
  // 1 s default waitFor lapses before the Alert.alert / requestInstall in the
  // consent path fires, even though it completes in <100 ms locally. Bump
  // the three CI-flaky tests' waitFor windows to 5 s; they still finish in
  // ~100 ms when nothing's contending.
  const CI_WAIT = { timeout: 5000 };

  it('shows apt consent dialog and proceeds with install on Continue', async () => {
    mockGetDownloadInfo.mockResolvedValue(
      makeDownloadInfo({ apt_packages: ['mpv', 'alsa-utils'] }),
    );
    alertSpy.mockImplementation((_title, _msg, buttons) => {
      const cont = (buttons as { text: string; onPress?: () => void }[] | undefined)
        ?.find((b) => b.text === 'Continue');
      cont?.onPress?.();
    });

    await pressInstall('Install');

    await waitFor(() => {
      expect(mockRequestInstall).toHaveBeenCalledTimes(1);
    });
    const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
    expect(rootCalls).toHaveLength(1);
    expect(rootCalls[0][1]).toContain('mpv, alsa-utils');
    expect(rootCalls[0][1]).toContain('root privileges');
    expect(mockNavigate).toHaveBeenCalledWith(
      'InstallProgress',
      expect.objectContaining({ commandName: 'mpv-play' }),
    );
  });

  it('does not call requestInstall when user cancels the apt consent dialog', async () => {
    mockGetDownloadInfo.mockResolvedValue(
      makeDownloadInfo({ apt_packages: ['mpv'] }),
    );
    alertSpy.mockImplementation((_title, _msg, buttons) => {
      const cancel = (buttons as { text: string; onPress?: () => void }[] | undefined)
        ?.find((b) => b.text === 'Cancel');
      cancel?.onPress?.();
    });

    await pressInstall('Install');

    await waitFor(() => {
      const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
      expect(rootCalls).toHaveLength(1);
    }, CI_WAIT);  // 5 s — fits inside jest.setTimeout(20000) above
    expect(mockRequestInstall).not.toHaveBeenCalled();
    // NB: mockApiClientGet is expected to have been called once at mount
    // by the version-discovery useEffect that drives the Install/Update
    // button label — that fetch is unrelated to the install flow this
    // test gates on, so we assert against the install-side mocks only.
    const installProgressNav = mockNavigate.mock.calls.find((c) => c[0] === 'InstallProgress');
    expect(installProgressNav).toBeUndefined();
  });

  it('treats onDismiss (Android hardware-back / outside-tap) as decline', async () => {
    mockGetDownloadInfo.mockResolvedValue(
      makeDownloadInfo({ apt_packages: ['mpv'] }),
    );
    alertSpy.mockImplementation((_title, _msg, _buttons, options) => {
      (options as { onDismiss?: () => void } | undefined)?.onDismiss?.();
    });

    await pressInstall('Install');

    await waitFor(() => {
      const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
      expect(rootCalls).toHaveLength(1);
    }, CI_WAIT);  // 5 s — fits inside jest.setTimeout(20000) above
    expect(mockRequestInstall).not.toHaveBeenCalled();
    // See sibling test for why mockApiClientGet is no longer asserted here.
    const installProgressNav = mockNavigate.mock.calls.find((c) => c[0] === 'InstallProgress');
    expect(installProgressNav).toBeUndefined();
  });

  it('skips consent dialog when manifest.apt_packages is empty', async () => {
    mockGetDownloadInfo.mockResolvedValue(makeDownloadInfo({ apt_packages: [] }));

    await pressInstall('Install');

    await waitFor(() => {
      expect(mockRequestInstall).toHaveBeenCalledTimes(1);
    }, CI_WAIT);  // 5 s — fits inside jest.setTimeout(20000) above
    const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
    expect(rootCalls).toHaveLength(0);
    expect(mockNavigate).toHaveBeenCalledWith(
      'InstallProgress',
      expect.objectContaining({ commandName: 'mpv-play' }),
    );
  });

  it('skips consent dialog when manifest has no apt_packages key', async () => {
    mockGetDownloadInfo.mockResolvedValue(makeDownloadInfo({}));

    await pressInstall('Install');

    await waitFor(() => {
      expect(mockRequestInstall).toHaveBeenCalledTimes(1);
    });
    const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
    expect(rootCalls).toHaveLength(0);
    expect(mockNavigate).toHaveBeenCalledWith(
      'InstallProgress',
      expect.objectContaining({ commandName: 'mpv-play' }),
    );
  });

  it('prompt-provider package never shows apt consent dialog (regression guard for placement)', async () => {
    mockGetPackageDetail.mockResolvedValue(promptProviderDetail);
    mockGetDownloadInfo.mockResolvedValue(
      makeDownloadInfo({ apt_packages: ['mpv'] }, 'fancy-prompt'),
    );

    const { getByText } = render(<StoreDetailScreen />, { wrapper });
    const button = await waitFor(() => getByText('Install to Command Center'));
    fireEvent.press(button);

    await waitFor(() => {
      expect(mockRequestCCInstall).toHaveBeenCalledTimes(1);
    });
    const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
    expect(rootCalls).toHaveLength(0);
    expect(mockRequestInstall).not.toHaveBeenCalled();
    expect(mockApiClientGet).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith(
      'InstallProgress',
      expect.objectContaining({ mode: 'cc-provider' }),
    );
  });

  it('shows Install Error alert when getDownloadInfo rejects (before consent gate runs)', async () => {
    mockGetDownloadInfo.mockRejectedValue(new Error('boom'));

    await pressInstall('Install');

    await waitFor(() => {
      const errorCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Install Error');
      expect(errorCalls).toHaveLength(1);
      expect(errorCalls[0][1]).toBe('boom');
    });
    const rootCalls = alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install');
    expect(rootCalls).toHaveLength(0);
    expect(mockRequestInstall).not.toHaveBeenCalled();
    const installProgressNav = mockNavigate.mock.calls.find((c) => c[0] === 'InstallProgress');
    expect(installProgressNav).toBeUndefined();
  });
});

describe('StoreDetailScreen — Pi-only packages and computers', () => {
  let alertSpy: jest.SpyInstance;
  const pi = { node_id: 'pi1', room: 'Kitchen', household_id: 'h1', node_kind: null, install_mode: 'tarball' };
  const desk = { node_id: 'desk1', room: 'Laptop', household_id: 'h1', node_kind: 'desktop', install_mode: null };
  const oldAgent = { node_id: 'desk2', room: 'Desktop', household_id: 'h1', install_mode: 'desktop-agent' };
  const CI_WAIT = { timeout: 5000 };

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockFetchNodeTools.mockResolvedValue({ client_tools: [] });
    mockRequestInstall.mockResolvedValue({ id: 'req-1', status: 'pending', created_at: '2026-01-01T00:00:00Z' });
    mockGetPackageDetail.mockResolvedValue(baseDetail);
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  const pressInstall = async (nodes: unknown[], manifest: Record<string, unknown>) => {
    mockApiClientGet.mockResolvedValue({ data: nodes });
    mockGetDownloadInfo.mockResolvedValue(makeDownloadInfo(manifest));
    const result = render(<StoreDetailScreen />, { wrapper });
    await waitFor(() => expect(result.getByTestId('package-install')).toBeEnabled());
    const button = result.getByTestId('package-install');
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.press(button);
    return result;
  };

  it('leaves a computer out when the package targets only Pi nodes', async () => {
    await pressInstall([pi, desk, oldAgent], { targets: ['node'] });

    await waitFor(() => expect(mockRequestInstall).toHaveBeenCalledTimes(1), CI_WAIT);
    expect(mockRequestInstall).toHaveBeenCalledWith('pi1', 'mpv-play', expect.any(String), 'v1.0.0');
    // The computers were ticked too; they're left out with a word why.
    expect(alertSpy.mock.calls.filter((c) => c[0] === 'Skipping computers')).toHaveLength(1);
  });

  it('says so instead of installing when only computers are left', async () => {
    await pressInstall([desk], { targets: ['node'] });

    await waitFor(() => {
      const calls = alertSpy.mock.calls.filter((c) => c[0] === 'Not for computers');
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toContain('MPV Play');
      expect(calls[0][1]).toContain('Raspberry Pi');
    }, CI_WAIT);
    expect(mockRequestInstall).not.toHaveBeenCalled();
  });

  it('never asks for root consent for a computer-only household', async () => {
    await pressInstall([desk], { apt_packages: ['mpv'] });

    await waitFor(() => {
      expect(alertSpy.mock.calls.filter((c) => c[0] === 'Not for computers')).toHaveLength(1);
    }, CI_WAIT);
    expect(alertSpy.mock.calls.filter((c) => c[0] === 'Root-privileged install')).toHaveLength(0);
    expect(mockRequestInstall).not.toHaveBeenCalled();
  });

  it('installs a package with no targets on a computer', async () => {
    await pressInstall([desk], {});

    await waitFor(() => expect(mockRequestInstall).toHaveBeenCalledTimes(1), CI_WAIT);
    expect(mockRequestInstall).toHaveBeenCalledWith('desk1', 'mpv-play', expect.any(String), 'v1.0.0');
  });

  it("names a lone computer by its name in the install progress", async () => {
    await pressInstall([{ ...desk, room: 'desktop', name: 'omarchy' }], {});

    await waitFor(() => {
      const nav = mockNavigate.mock.calls.find((c) => c[0] === 'InstallProgress');
      expect(nav).toBeDefined();
      expect(JSON.parse(nav![1].installs)[0].nodeName).toBe('omarchy');
    }, CI_WAIT);
  });

  it('installs on both kinds when the package targets the desktop too', async () => {
    await pressInstall([pi, desk], { targets: ['node', 'desktop'] });

    await waitFor(() => {
      const nav = mockNavigate.mock.calls.find((c) => c[0] === 'InstallProgress');
      expect(nav).toBeDefined();
      const ids = JSON.parse(nav![1].installs).map((n: { nodeId: string }) => n.nodeId);
      expect(ids).toEqual(['pi1', 'desk1']);
    }, CI_WAIT);
  });

  it('lists each node with its state, unticks offline nodes, and names the action', async () => {
    mockApiClientGet.mockResolvedValue({ data: [pi, { ...desk, online: false }] });
    mockFetchNodeTools.mockImplementation(async (id: string) =>
      id === 'pi1'
        ? { client_tools: [], installed_packages: [{ name: 'mpv-play', version: '0.9.0' }] }
        : { client_tools: [] },
    );
    const result = render(<StoreDetailScreen />, { wrapper });
    await waitFor(() => expect(result.getByText('Update Kitchen')).toBeTruthy(), CI_WAIT);
    expect(result.getByText('v0.9.0 \u2192 v1.0.0')).toBeTruthy();
    expect(result.getByText('Offline')).toBeTruthy();
    // Ticking the offline computer adds it to the action.
    fireEvent.press(result.getByTestId('package-node-desk1'));
    expect(result.getByText('Install on Laptop \u00b7 Update Kitchen')).toBeTruthy();
  });
});

// Item 267: an installed add-on opens its Secrets page on that node.
it("offers Set up on a node it is installed on, opening the add-on's Secrets page", async () => {
  mockApiClientGet.mockResolvedValue({ data: [{ node_id: 'pi1', room: 'Kitchen', household_id: 'h1', node_kind: null }, { node_id: 'pi2', room: 'Den', household_id: 'h1', node_kind: null }] });
  mockFetchNodeTools.mockImplementation(async (id: string) => ({
    client_tools: [],
    installed_packages: id === 'pi1' ? [{ name: 'mpv-play', version: '1.0.0' }] : [],
  }));
  const s = render(<StoreDetailScreen />, { wrapper });
  fireEvent.press(await s.findByTestId('package-node-pi1-setup'));
  expect(mockNavigate).toHaveBeenCalledWith('AddonSetup', { nodeId: 'pi1', pkg: 'mpv-play' });
  expect(s.queryByTestId('package-node-pi2-setup')).toBeNull();
});
