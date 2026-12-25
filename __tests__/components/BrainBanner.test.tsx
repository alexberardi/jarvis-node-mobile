import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import apiClient from '../../src/api/apiClient';
import BrainBanner from '../../src/components/BrainBanner';
import { setServiceConfig } from '../../src/config/serviceConfig';
import { PaperWrapper } from '../testUtils';

jest.mock('../../src/api/apiClient', () => ({ __esModule: true, default: { get: jest.fn() } }));
let mockAuthed = true;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { isAuthenticated: mockAuthed } }),
}));

const get = apiClient.get as jest.Mock;
const ADMIN = 'http://10.0.0.5:7710';

const clients: QueryClient[] = [];
afterEach(() => clients.splice(0).forEach((c) => c.clear())); // stop the poll timers

const renderBanner = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <PaperWrapper>
        <BrainBanner />
      </PaperWrapper>
    </QueryClientProvider>,
  );
};

const credit = {
  kind: 'credit',
  provider: 'claude',
  company: 'Anthropic',
  billing_url: 'https://platform.claude.com/settings/billing',
  reason: 'Claude says your key has run out of credit.',
  since: '2026-12-24T09:12:00Z',
};

describe('BrainBanner (N7, brain down)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthed = true;
    setServiceConfig({
      authBaseUrl: 'http://10.0.0.5:7701',
      commandCenterUrl: 'http://10.0.0.5:7703',
      configServiceUrl: 'http://10.0.0.5:7700',
      notificationsUrl: '',
      pantryUrl: '',
      adminUrl: ADMIN,
    });
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });

  it('reads the web app setup state and says why Jarvis cannot think, with both fixes', async () => {
    get.mockResolvedValue({ data: { superuser: true, brain_problem: credit } });
    renderBanner();

    expect(await screen.findByText("Jarvis can't think right now")).toBeTruthy();
    expect(get).toHaveBeenCalledWith(`${ADMIN}/api/setup/state`, expect.anything());
    expect(screen.getByText(/Claude says your key has run out of credit\./)).toBeTruthy();

    fireEvent.press(screen.getByText('Add credit at Anthropic'));
    expect(Linking.openURL).toHaveBeenCalledWith(credit.billing_url);
    fireEvent.press(screen.getByText('Use a different brain'));
    expect(Linking.openURL).toHaveBeenCalledWith(`${ADMIN}/admin/brain`);
  });

  it('offers no credit button when the problem is not credit or has no billing page', async () => {
    get.mockResolvedValue({
      data: { brain_problem: { kind: 'key', company: 'Anthropic', reason: 'Claude says your key was turned off.', since: '' } },
    });
    renderBanner();

    expect(await screen.findByText('Use a different brain')).toBeTruthy();
    expect(screen.queryByTestId('brain-banner-credit')).toBeNull();
  });

  it('offers no credit button for a problem other than credit, even with a billing page', async () => {
    get.mockResolvedValue({ data: { brain_problem: { ...credit, kind: 'unreachable', reason: 'Claude is not answering.' } } });
    renderBanner();

    expect(await screen.findByText('Use a different brain')).toBeTruthy();
    expect(screen.queryByTestId('brain-banner-credit')).toBeNull();
  });

  it('shows nothing when the brain works (or the token is not the superuser’s)', async () => {
    get.mockResolvedValue({ data: { superuser: false } });
    renderBanner();
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId('brain-banner')).toBeNull();
  });

  it('shows nothing when the call fails', async () => {
    get.mockRejectedValue(new Error('Network Error'));
    renderBanner();
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId('brain-banner')).toBeNull();
  });

  it('gives the screens below a top inset of 0 only while it shows', async () => {
    // The jest.setup mock's inset is 0 already: give the status bar a height, so 0 means the override.
    const statusBar = { top: 24, right: 0, bottom: 0, left: 0 };
    jest.spyOn(require('react-native-safe-area-context'), 'useSafeAreaInsets').mockReturnValue(statusBar);
    const renderWith = () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      clients.push(client);
      return render(
        <QueryClientProvider client={client}>
          <PaperWrapper>
            <BrainBanner>
              <SafeAreaInsetsContext.Consumer>{(i) => <Text testID="top">{String(i?.top)}</Text>}</SafeAreaInsetsContext.Consumer>
            </BrainBanner>
          </PaperWrapper>
        </QueryClientProvider>,
      );
    };
    get.mockResolvedValue({ data: { brain_problem: credit } });
    const down = renderWith();
    await down.findByTestId('brain-banner');
    expect(down.getByTestId('top')).toHaveTextContent('0');
    down.unmount();

    get.mockResolvedValue({ data: {} });
    const up = renderWith();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(up.queryByTestId('brain-banner')).toBeNull();
    expect(up.getByTestId('top')).toHaveTextContent('24'); // the screens keep the status bar's inset
  });

  it('does not ask while signed out, or on a server with no web app', async () => {
    mockAuthed = false;
    renderBanner();
    expect(screen.queryByTestId('brain-banner')).toBeNull();
    expect(get).not.toHaveBeenCalled();

    mockAuthed = true;
    setServiceConfig({ authBaseUrl: 'a', commandCenterUrl: 'c', configServiceUrl: null, notificationsUrl: '', pantryUrl: '' });
    renderBanner();
    await waitFor(() => expect(screen.queryByTestId('brain-banner')).toBeNull());
    expect(get).not.toHaveBeenCalled();
  });
});
