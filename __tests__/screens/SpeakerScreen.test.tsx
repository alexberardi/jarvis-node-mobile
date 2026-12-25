/**
 * SpeakerScreen: one Jarvis speaker's page (simple setup 5b, mockup PhoneSpeaker): status,
 * volume saved on release, N5's test sound, room and name in one dialog, Advanced.
 */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import SpeakerScreen from '../../src/screens/Devices/SpeakerScreen';
import { lightTheme } from '../../src/theme';
import * as nodeApi from '../../src/api/nodeApi';
import * as smartHomeApi from '../../src/api/smartHomeApi';

jest.mock('@react-native-community/slider', () => {
  const { View } = require('react-native');
  return (props: any) => <View {...props} />;
});
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh-1' } }) }));
jest.mock('../../src/api/nodeApi', () => ({
  listNodes: jest.fn(),
  getNodeConfigValues: jest.fn(),
  playTestSound: jest.fn(),
  updateNode: jest.fn(),
  updateNodeConfig: jest.fn(),
}));
jest.mock('../../src/api/smartHomeApi', () => ({ listRooms: jest.fn() }));

const api = nodeApi as jest.Mocked<typeof nodeApi>;
const rooms = smartHomeApi as jest.Mocked<typeof smartHomeApi>;

const node = (over: Partial<nodeApi.NodeInfo> = {}) =>
  ({ node_id: 'node-1', room: 'Kitchen', name: 'Kitchen speaker', online: true, last_seen: null, household_id: 'hh-1', ...over }) as nodeApi.NodeInfo;

const navigation = { goBack: jest.fn(), navigate: jest.fn(), getParent: jest.fn() };
const parent = { navigate: jest.fn() };

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}>
        <SpeakerScreen navigation={navigation as any} route={{ key: 'k', name: 'Speaker', params: { nodeId: 'node-1' } } as any} />
      </QueryClientProvider>
    </PaperProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  navigation.getParent.mockReturnValue(parent);
  api.listNodes.mockResolvedValue([node()]);
  api.getNodeConfigValues.mockResolvedValue({ volume_percent: 40 });
  api.playTestSound.mockResolvedValue(undefined);
  api.updateNodeConfig.mockResolvedValue(undefined);
  api.updateNode.mockResolvedValue(node());
  rooms.listRooms.mockResolvedValue([
    { id: 'r1', name: 'Kitchen' },
    { id: 'r2', name: 'Bedroom' },
  ] as any);
});

it('shows the speaker\'s name, how it is doing, its volume and its room', async () => {
  const s = renderScreen();
  expect(await s.findByText('Kitchen speaker')).toBeTruthy();
  expect(s.getByTestId('speaker-status').props.children).toBe('Working');
  expect(await s.findByText('40%')).toBeTruthy();
  expect(s.getByTestId('speaker-volume').props.value).toBe(40);
  expect(s.getByTestId('speaker-room').props.children).toBe('Kitchen');
});

it('plays the test sound and says it starts quiet', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('speaker-test-sound'));
  await waitFor(() => expect(api.playTestSound).toHaveBeenCalledWith('node-1'));
  expect(await s.findByText('Playing a test sound. It starts quiet.')).toBeTruthy();
});

it('says so in plain words when the test sound fails', async () => {
  api.playTestSound.mockRejectedValue(new Error('Request failed with status code 502'));
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('speaker-test-sound'));
  expect(await s.findByText("Couldn't play the test sound. Check that the speaker is on, then try again.")).toBeTruthy();
  expect(s.queryByText(/502/)).toBeNull();
});

it('saves the volume when the slider is let go', async () => {
  const s = renderScreen();
  const slider = await s.findByTestId('speaker-volume');
  api.getNodeConfigValues.mockResolvedValue({ volume_percent: 65 });
  await act(async () => {
    slider.props.onValueChange(65);
    await slider.props.onSlidingComplete(65);
  });
  expect(api.updateNodeConfig).toHaveBeenCalledWith('node-1', { volume_percent: 65 });
  expect(await s.findByText('65%')).toBeTruthy();
});

it('does not save when the slider is let go where it was', async () => {
  const s = renderScreen();
  const slider = await s.findByTestId('speaker-volume');
  await act(async () => {
    await slider.props.onSlidingComplete(40);
  });
  expect(api.updateNodeConfig).not.toHaveBeenCalled();
});

it('says when the speaker is offline, with no slider and no test sound', async () => {
  api.listNodes.mockResolvedValue([node({ online: false, last_seen: null })]);
  const s = renderScreen();
  expect(await s.findByText('Offline.')).toBeTruthy();
  expect(s.getByText('The volume can be changed once the speaker is back online.')).toBeTruthy();
  expect(s.queryByTestId('speaker-volume')).toBeNull();
  expect(s.getByTestId('speaker-test-sound')).toBeDisabled();
  expect(api.getNodeConfigValues).not.toHaveBeenCalled();
});

it('moves and renames the speaker from one Change dialog', async () => {
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('speaker-change'));
  fireEvent.press(await s.findByTestId('speaker-change-room-Bedroom'));
  fireEvent.changeText(s.getByTestId('speaker-change-name'), 'Bedside speaker');
  fireEvent.press(s.getByTestId('speaker-change-save'));
  await waitFor(() => expect(api.updateNode).toHaveBeenCalledWith('node-1', { name: 'Bedside speaker', room: 'Bedroom' }));
  await waitFor(() => expect(s.queryByTestId('speaker-change-dialog')).toBeNull());
});

it('keeps the technical bits under Advanced, with a way to its full settings', async () => {
  const s = renderScreen();
  await s.findByText('Kitchen speaker');
  expect(s.queryByText('Speaker id: node-1')).toBeNull();
  fireEvent.press(s.getByTestId('advanced-speaker-toggle'));
  expect(s.getByText('Speaker id: node-1')).toBeTruthy();
  fireEvent.press(s.getByTestId('speaker-settings'));
  expect(parent.navigate).toHaveBeenCalledWith('HouseholdTab', { screen: 'NodeDetail', params: { nodeId: 'node-1' }, initial: false });
});

it('says when the speaker is no longer in the home', async () => {
  api.listNodes.mockResolvedValue([]);
  const s = renderScreen();
  expect(await s.findByTestId('speaker-not-found')).toBeTruthy();
});
