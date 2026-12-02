import { startCameraWebRTC, stopCameraWebRTC } from '../../src/api/cameraApi';
import { openCameraSession } from '../../src/services/cameraWebRTC';

jest.mock('../../src/api/cameraApi', () => ({ startCameraWebRTC: jest.fn(), stopCameraWebRTC: jest.fn() }));

/** A fake peer: gathering completes when the test says so; the answer settles the audio direction. */
class MockPC {
  static last: MockPC;
  static answeredAudio: string | null = 'sendrecv';
  iceGatheringState = 'new';
  localDescription: { sdp: string } | null = null;
  remote: unknown;
  closed = false;
  transceivers: unknown[] = [];
  sent: unknown[] = [];
  listeners: Record<string, ((e?: unknown) => void)[]> = {};
  audio = { currentDirection: null as string | null, sender: { replaceTrack: async (t: unknown) => { this.sent.push(t); } } };
  constructor() { MockPC.last = this; }
  addTransceiver(kind: string, init: unknown) { this.transceivers.push([kind, init]); return this.audio; }
  addEventListener(type: string, fn: (e?: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  removeEventListener(type: string, fn: () => void) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); }
  async createOffer() { return { type: 'offer', sdp: 'offer-no-candidates' }; }
  async setLocalDescription() { this.localDescription = { sdp: 'offer-no-candidates' }; }
  async setRemoteDescription(d: unknown) {
    this.remote = d;
    this.audio.currentDirection = MockPC.answeredAudio;
    this.listeners.track?.forEach((f) => f({ track: { kind: 'video' } }));
  }
  close() { this.closed = true; }
  gather() {
    this.localDescription = { sdp: 'offer-with-candidates' };
    this.iceGatheringState = 'complete';
    this.listeners.icegatheringstatechange?.forEach((f) => f());
  }
}

jest.mock('react-native-webrtc', () => ({
  RTCPeerConnection: jest.fn(() => new MockPC()),
  MediaStream: class { tracks: unknown[] = []; addTrack(t: unknown) { this.tracks.push(t); } },
}));

const answered = { answer: 'answer-sdp', session: 'http://cc/api/v0/cameras/webrtc/s1' };
const tick = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  MockPC.answeredAudio = 'sendrecv';
  (stopCameraWebRTC as jest.Mock).mockResolvedValue(undefined);
});

it('posts the offer once ICE gathering is complete and applies the answer', async () => {
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  expect(startCameraWebRTC).not.toHaveBeenCalled(); // no trickle: waits for every candidate
  MockPC.last.gather();
  const session = await opening;
  expect(MockPC.last.transceivers).toEqual([['video', { direction: 'recvonly' }], ['audio', { direction: 'sendrecv' }]]);
  expect(startCameraWebRTC).toHaveBeenCalledWith('hh', 'cam', 'offer-with-candidates');
  expect(MockPC.last.remote).toEqual({ type: 'answer', sdp: 'answer-sdp' });
  expect(session.audio).toBe('talk');
  expect((session.stream as unknown as { tracks: unknown[] }).tracks).toEqual([{ kind: 'video' }]);

  session.close();
  session.close();
  await tick();
  expect(stopCameraWebRTC).toHaveBeenCalledTimes(1);
  expect(stopCameraWebRTC).toHaveBeenCalledWith(answered.session);
  expect(MockPC.last.closed).toBe(true);
});

it.each([
  ['sendrecv', 'talk'],
  ['recvonly', 'listen'], // cc answered sendonly: the camera has no speaker
  ['inactive', 'none'],
  [null, 'none'],
])('an answered audio direction of %s means %s', async (dir, audio) => {
  MockPC.answeredAudio = dir;
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  expect((await opening).audio).toBe(audio);
});

it('talks by putting the microphone on the audio sender, and stops with null', async () => {
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  const session = await opening;
  const mic = { kind: 'audio' };
  await session.talk(mic as never);
  await session.talk(null);
  expect(MockPC.last.sent).toEqual([mic, null]);
});

it('ends the session when the view is left before the answer is applied', async () => {
  let cancelled = false;
  (startCameraWebRTC as jest.Mock).mockImplementation(async () => { cancelled = true; return answered; });
  const opening = openCameraSession('hh', 'cam', () => cancelled);
  await tick();
  MockPC.last.gather();
  await expect(opening).rejects.toThrow('cancelled');
  await tick();
  expect(stopCameraWebRTC).toHaveBeenCalledWith(answered.session);
  expect(MockPC.last.closed).toBe(true);
});

it('closes the peer and reports the error when the server refuses', async () => {
  (startCameraWebRTC as jest.Mock).mockRejectedValue(new Error('Camera not found'));
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  await expect(opening).rejects.toThrow('Camera not found');
  expect(MockPC.last.closed).toBe(true);
  expect(stopCameraWebRTC).not.toHaveBeenCalled();
});
