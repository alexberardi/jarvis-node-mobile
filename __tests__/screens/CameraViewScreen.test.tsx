import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import CameraViewScreen, { CONNECT_LIMIT_MS } from '../../src/screens/Devices/CameraViewScreen';
import { lightTheme } from '../../src/theme';
import { openCameraSession } from '../../src/services/cameraWebRTC';
import { startCameraStream } from '../../src/api/cameraApi';

jest.mock('../../src/services/cameraWebRTC', () => ({
  openCameraSession: jest.fn(),
  events: (pc: unknown) => pc,
}));
jest.mock('../../src/api/cameraApi', () => ({
  startCameraStream: jest.fn(),
  stopCameraStream: jest.fn(() => Promise.resolve()),
  getCameraStreamUrl: (name: string, path: string) => `http://cc/stream/${name}/${path}`,
}));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { accessToken: 't', households: [{ id: 'h1', role: 'member' }] } }) }));
jest.mock('expo-av', () => {
  const { View } = require('react-native');
  return { Video: (p: object) => <View testID="hls-video" {...p} />, ResizeMode: { CONTAIN: 'contain' } };
});
const mockGetUserMedia = jest.fn();
const mockInCall = { start: jest.fn(), stop: jest.fn() };
jest.mock('react-native-incall-manager', () => ({
  __esModule: true,
  default: { start: (...a: unknown[]) => mockInCall.start(...a), stop: () => mockInCall.stop() },
}));
jest.mock('react-native-webrtc', () => {
  const { View } = require('react-native');
  return {
    RTCView: (p: object) => <View testID="rtc-video" {...p} />,
    mediaDevices: { getUserMedia: (...a: unknown[]) => mockGetUserMedia(...a) },
  };
});

/** A fake session whose peer connects when the test says so. */
function fakeSession(audio: 'talk' | 'listen' | 'none') {
  const listeners: (() => void)[] = [];
  const soundTrack = { enabled: true };
  const pc = {
    connectionState: 'new',
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
  };
  return {
    session: {
      pc,
      stream: { toURL: () => 'stream-1', getAudioTracks: () => [soundTrack] },
      audio,
      talk: jest.fn(() => Promise.resolve()),
      close: jest.fn(),
    },
    soundTrack,
    connect: (state = 'connected') => act(() => { pc.connectionState = state; listeners.forEach((f) => f()); }),
  };
}

const route = { params: { deviceId: 'c1', householdId: 'h1', deviceName: 'Porch' } };
const renderScreen = () =>
  render(
    <PaperProvider theme={lightTheme}>
      <CameraViewScreen navigation={{ goBack: jest.fn() } as never} route={route as never} />
    </PaperProvider>,
  );

beforeEach(() => jest.clearAllMocks());

it('plays the camera over WebRTC with sound and hold to talk', async () => {
  const { session, soundTrack, connect } = fakeSession('talk');
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  const mic = { stop: jest.fn() };
  mockGetUserMedia.mockResolvedValue({ getAudioTracks: () => [mic] });
  const { unmount } = renderScreen();
  expect(screen.getByText('Connecting to the camera…')).toBeTruthy();
  expect(openCameraSession).toHaveBeenCalledWith('h1', 'c1', expect.any(Function));
  await act(async () => {});
  connect();
  expect(screen.getByText('Live')).toBeTruthy();
  expect(screen.getByTestId('rtc-video').props.streamURL).toBe('stream-1');

  fireEvent.press(screen.getByRole('switch', { name: 'Sound' }));
  expect(soundTrack.enabled).toBe(false);

  const talk = screen.getByText('Hold to talk');
  await act(async () => { fireEvent(talk, 'pressIn'); });
  expect(session.talk).toHaveBeenLastCalledWith(mic);
  expect(screen.getByText('Talking')).toBeTruthy();
  fireEvent(screen.getByText('Talking'), 'pressOut');
  expect(session.talk).toHaveBeenLastCalledWith(null);
  expect(screen.getByText('Hold to talk')).toBeTruthy();

  unmount();
  expect(session.close).toHaveBeenCalled();
  expect(mic.stop).toHaveBeenCalled();
});

it('says why talking failed when the microphone is refused', async () => {
  const { session, connect } = fakeSession('talk');
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  mockGetUserMedia.mockRejectedValue(new Error('Permission denied'));
  renderScreen();
  await act(async () => {});
  connect();
  await act(async () => { fireEvent(screen.getByText('Hold to talk'), 'pressIn'); });
  expect(screen.getByText(/can't use the microphone/)).toBeTruthy();
  expect(session.talk).not.toHaveBeenCalled();
});

it('offers listening only on a camera without a speaker', async () => {
  const { session, connect } = fakeSession('listen');
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  renderScreen();
  await act(async () => {});
  connect();
  expect(screen.getByText(/Listen only/)).toBeTruthy();
  expect(screen.queryByText('Hold to talk')).toBeNull();
});

it('falls back to HLS when WebRTC is refused', async () => {
  (openCameraSession as jest.Mock).mockRejectedValue(new Error('404'));
  (startCameraStream as jest.Mock).mockResolvedValue({ stream_name: 's', hls_url: '' });
  renderScreen();
  expect(await screen.findByText("Delayed view, talking isn't available.")).toBeTruthy();
  expect(screen.getByTestId('hls-video').props.source.uri).toBe('http://cc/stream/s/stream.m3u8');
});

it("says why when the server can't open the camera, without trying HLS", async () => {
  const refused = Object.assign(new Error('Request failed with status code 504'), {
    response: { status: 504, data: { detail: 'Timed out waiting for node response' } },
  });
  (openCameraSession as jest.Mock).mockRejectedValueOnce(refused);
  renderScreen();
  expect(await screen.findByText(/The camera didn't answer/)).toBeTruthy();
  expect(screen.queryByText(/Timed out/)).toBeNull();
  expect(startCameraStream).not.toHaveBeenCalled();
  (openCameraSession as jest.Mock).mockReturnValue(new Promise(() => {}));
  await act(async () => { fireEvent.press(screen.getByText('Try again')); });
  expect(openCameraSession).toHaveBeenCalledTimes(2);
});

it('writes its own words when the HLS stream is refused, not the server detail', async () => {
  (openCameraSession as jest.Mock).mockRejectedValue(new Error('Network Error'));
  (startCameraStream as jest.Mock).mockRejectedValue({ response: { status: 500, data: { detail: 'go2rtc: stream not found' } } });
  renderScreen();
  expect(await screen.findByText("Couldn't open the camera.")).toBeTruthy();
  expect(screen.queryByText(/go2rtc/)).toBeNull();
  expect(screen.getByText('Try again')).toBeTruthy();
});

it('says Jarvis is unreachable rather than "Network Error" when HLS gets no answer', async () => {
  (openCameraSession as jest.Mock).mockRejectedValue(new Error('Network Error'));
  (startCameraStream as jest.Mock).mockRejectedValue(new Error('Network Error'));
  renderScreen();
  expect(await screen.findByText("Couldn't reach Jarvis. Check your connection and try again.")).toBeTruthy();
});

it('falls back to HLS when the peer does not connect in time', async () => {
  jest.useFakeTimers();
  try {
    const { session } = fakeSession('talk');
    (openCameraSession as jest.Mock).mockResolvedValue(session);
    (startCameraStream as jest.Mock).mockResolvedValue({ stream_name: 's', hls_url: '' });
    renderScreen();
    await act(async () => {});
    await act(async () => { jest.advanceTimersByTime(CONNECT_LIMIT_MS); });
    expect(session.close).toHaveBeenCalled();
    expect(await screen.findByText("Delayed view, talking isn't available.")).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('offers to try again when a live connection is lost', async () => {
  const { session, connect } = fakeSession('none');
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  renderScreen();
  await act(async () => {});
  connect();
  expect(screen.queryByRole('switch', { name: 'Sound' })).toBeNull(); // no sound: no controls
  connect('failed');
  expect(screen.getByText('The connection to the camera was lost.')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Try again')); });
  expect(openCameraSession).toHaveBeenCalledTimes(2);
});

it('says talking failed, not the microphone, when the server refuses the talk channel', async () => {
  const { session, connect } = fakeSession('talk');
  session.talk.mockRejectedValueOnce(new Error('Session not found'));
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  mockGetUserMedia.mockResolvedValue({ getAudioTracks: () => [{ stop: jest.fn() }] });
  renderScreen();
  await act(async () => {});
  connect();
  await act(async () => { fireEvent(screen.getByText('Hold to talk'), 'pressIn'); });
  expect(screen.getByText(/Couldn't start talking/)).toBeTruthy();
  expect(screen.queryByText('Talking')).toBeNull();
});

it('plays the camera on the loudspeaker while the live view is open', async () => {
  const { session } = fakeSession('talk');
  (openCameraSession as jest.Mock).mockResolvedValue(session);
  const { unmount } = renderScreen();
  await act(async () => {});
  expect(mockInCall.start).toHaveBeenCalledWith({ media: 'video' });
  expect(mockInCall.stop).not.toHaveBeenCalled();
  unmount();
  expect(mockInCall.stop).toHaveBeenCalledTimes(1);
});
