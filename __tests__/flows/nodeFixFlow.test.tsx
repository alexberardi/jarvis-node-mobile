import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { getNode, sendProblemReport } from '../../src/api/nodeApi';
import NodeFixScreen from '../../src/screens/Nodes/NodeFixScreen';
import { PaperWrapper } from '../testUtils';

// L1 FLOW INTEGRATION: Help me fix it (jarvis-server SIMPLE-SETUP N8, the PhoneFix mockup) for an
// offline speaker: the light question and its next step, then the report to whoever set up
// Jarvis, with the server's answers (sent, 429, 409). Only the API leaves are mocked.

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: { nodeId: 'node-kitchen' } }),
}));
jest.mock('../../src/api/nodeApi', () => ({
  getNode: jest.fn(),
  sendProblemReport: jest.fn(),
  nodeErrorMessage: (e: any, fb: string) => e?.response?.data?.detail ?? e?.message ?? fb,
}));

const OFFLINE = {
  node_id: 'node-kitchen',
  room: 'Kitchen',
  online: false,
  last_seen: '2026-12-24T09:12:00Z',
  node_kind: null,
} as any;

const clients: QueryClient[] = [];
afterEach(() => clients.splice(0).forEach((c) => c.clear())); // stop the poll timers

const renderFix = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <PaperWrapper>
        <NodeFixScreen />
      </PaperWrapper>
    </QueryClientProvider>,
  );
};

const httpError = (status: number, detail: string) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: { detail } } });

describe('Help me fix it — flow integration (NodeFixScreen)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getNode as jest.Mock).mockResolvedValue(OFFLINE);
  });

  it('walks the checks for an offline speaker and sends "light on" with the report', async () => {
    (sendProblemReport as jest.Mock).mockResolvedValue(['Sam', 'Alex']);
    renderFix();

    expect(await screen.findByText('The Kitchen speaker is offline')).toBeTruthy();
    expect(getNode).toHaveBeenCalledWith('node-kitchen');
    expect(screen.getByText(/It stopped answering at .+\. Let's check a few things\./)).toBeTruthy();
    expect(screen.getByText('Your Jarvis computer is on and working')).toBeTruthy();
    expect(screen.getByText("Is the speaker's light on?")).toBeTruthy();

    fireEvent.press(screen.getByText('Yes'));
    expect(screen.getByText(/unplug it for 10 seconds and plug it back in/)).toBeTruthy();

    fireEvent.press(screen.getByText('Send a report to whoever set up Jarvis'));
    await waitFor(() => expect(sendProblemReport).toHaveBeenCalledWith('node-kitchen', true));
    expect(await screen.findByText('Sent to Sam and Alex.')).toBeTruthy();
    expect(screen.queryByText('Send a report to whoever set up Jarvis')).toBeNull();
  });

  it('names the speaker by a readable room, not its slug', async () => {
    (getNode as jest.Mock).mockResolvedValue({ ...OFFLINE, room: 'living_room' });
    renderFix();

    expect(await screen.findByText('The living room speaker is offline')).toBeTruthy();
    expect(screen.queryAllByText(/living_room/)).toHaveLength(0);
  });

  it('"No, it’s dark" says to check the outlet and reports light off', async () => {
    (sendProblemReport as jest.Mock).mockResolvedValue(['Sam']);
    renderFix();

    fireEvent.press(await screen.findByText("No, it's dark"));
    expect(screen.getByText(/Check that it's plugged in and the outlet works/)).toBeTruthy();
    fireEvent.press(screen.getByText('Send a report to whoever set up Jarvis'));
    await waitFor(() => expect(sendProblemReport).toHaveBeenCalledWith('node-kitchen', false));
    expect(await screen.findByText('Sent to Sam.')).toBeTruthy();
  });

  it('reports null when the light question was not answered, and shows a 429 in plain words', async () => {
    (sendProblemReport as jest.Mock).mockRejectedValue(
      httpError(429, 'You already sent a report about this device in the last hour'),
    );
    renderFix();

    fireEvent.press(await screen.findByText('Send a report to whoever set up Jarvis'));
    await waitFor(() => expect(sendProblemReport).toHaveBeenCalledWith('node-kitchen', null));
    expect(await screen.findByText('You already sent a report about this device in the last hour')).toBeTruthy();
    // Still offered: a later try may work.
    expect(screen.getByText('Send a report to whoever set up Jarvis')).toBeTruthy();
  });

  it('shows the 409 when nobody in this home can be told', async () => {
    (sendProblemReport as jest.Mock).mockRejectedValue(httpError(409, 'Nobody in this home can be told: it has no admin'));
    renderFix();

    fireEvent.press(await screen.findByText('Send a report to whoever set up Jarvis'));
    expect(await screen.findByText('Nobody in this home can be told: it has no admin')).toBeTruthy();
  });

  it('says so when the speaker is back online', async () => {
    (getNode as jest.Mock).mockResolvedValue({ ...OFFLINE, online: true });
    renderFix();

    expect(await screen.findByText('The Kitchen speaker is back online')).toBeTruthy();
    expect(screen.getByText('The Kitchen speaker is talking to Jarvis again.')).toBeTruthy();
    expect(screen.queryByText('Send a report to whoever set up Jarvis')).toBeNull();
  });

  it('offers a retry when the speaker cannot be loaded', async () => {
    (getNode as jest.Mock).mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue(OFFLINE);
    renderFix();

    fireEvent.press(await screen.findByText('Try again'));
    expect(await screen.findByText('The Kitchen speaker is offline')).toBeTruthy();
  });

  it('goes back to the speaker', async () => {
    renderFix();
    fireEvent.press(await screen.findByTestId('node-fix-back'));
    expect(mockGoBack).toHaveBeenCalled();
  });
});
