import { RTCPeerConnection } from 'react-native-webrtc';

import { getCameraICEServers, renegotiateCameraWebRTC, startCameraWebRTC, stopCameraWebRTC } from '../../src/api/cameraApi';
import { openCameraSession } from '../../src/services/cameraWebRTC';

jest.mock('../../src/api/cameraApi', () => ({ getCameraICEServers: jest.fn(), startCameraWebRTC: jest.fn(), stopCameraWebRTC: jest.fn(), renegotiateCameraWebRTC: jest.fn() }));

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
  /** What happened on the talk channel, in order: replaceTrack, direction changes, offers and answers. */
  log: unknown[] = [];
  listeners: Record<string, ((e?: unknown) => void)[]> = {};
  audio = {
    currentDirection: null as string | null,
    dir: 'recvonly',
    get direction() { return this.dir; },
    set direction(d: string) { this.dir = d; MockPC.last.log.push(['direction', d]); },
    sender: { replaceTrack: async (t: unknown) => { this.sent.push(t); this.log.push(['track', t]); } },
  };
  offers = 0;
  constructor() { MockPC.last = this; }
  addTransceiver(kind: string, init: unknown) { this.transceivers.push([kind, init]); return this.audio; }
  addEventListener(type: string, fn: (e?: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  removeEventListener(type: string, fn: () => void) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); }
  async createOffer() { this.offers++; return { type: 'offer', sdp: this.offers > 1 ? `reoffer-${this.offers}` : 'offer-no-candidates' }; }
  async setLocalDescription(d?: { sdp: string }) { this.localDescription = { sdp: d?.sdp ?? 'offer-no-candidates' }; }
  async setRemoteDescription(d: unknown) {
    if (this.remote) { this.log.push(['answer', (d as { sdp: string }).sdp]); this.remote = d; return; }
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

const answered = { answer: 'answer-sdp', session: 'http://cc/api/v0/cameras/webrtc/s1', speaker: true };
const tick = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  MockPC.answeredAudio = 'recvonly';
  (stopCameraWebRTC as jest.Mock).mockResolvedValue(undefined);
  (getCameraICEServers as jest.Mock).mockResolvedValue([]);
  (renegotiateCameraWebRTC as jest.Mock).mockImplementation(async (_s: string, offer: string) => `answer-to-${offer}`);
});

it("gives the peer the household's TURN server before it offers", async () => {
  const turn = { urls: ['turn:turn.example.com:3478'], username: '1767225600:user2', credential: 'c' };
  (getCameraICEServers as jest.Mock).mockResolvedValue([turn]);
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  expect(getCameraICEServers).toHaveBeenCalledWith('hh');
  expect(RTCPeerConnection).toHaveBeenCalledWith({ iceServers: [turn] });
  MockPC.last.gather();
  await opening;
});

it('posts a listen-only offer once ICE gathering is complete and applies the answer', async () => {
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  expect(startCameraWebRTC).not.toHaveBeenCalled(); // no trickle: waits for every candidate
  MockPC.last.gather();
  const session = await opening;
  // Listen-only: a native WebRTC stack opens the microphone whenever audio can send.
  expect(MockPC.last.transceivers).toEqual([['video', { direction: 'recvonly' }], ['audio', { direction: 'recvonly' }]]);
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
  [true, 'recvonly', 'talk'], // cc says the camera has a speaker
  [true, 'inactive', 'talk'], // a speaker on a camera without sound
  [false, 'recvonly', 'listen'],
  [false, 'inactive', 'none'],
  [false, null, 'none'],
] as const)('speaker %s with the audio answered %s means %s', async (speaker, dir, audio) => {
  MockPC.answeredAudio = dir;
  (startCameraWebRTC as jest.Mock).mockResolvedValue({ ...answered, speaker });
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  expect((await opening).audio).toBe(audio);
});

it('opens the talk channel only while Talk is held: press and release renegotiate', async () => {
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  const session = await opening;
  const pc = MockPC.last;
  const mic = { kind: 'audio' };
  const press = session.talk(mic as never);
  const release = session.talk(null); // let go before the press finished: it waits its turn
  await Promise.all([press, release]);
  expect(renegotiateCameraWebRTC).toHaveBeenNthCalledWith(1, answered.session, 'reoffer-2');
  expect(renegotiateCameraWebRTC).toHaveBeenNthCalledWith(2, answered.session, 'reoffer-3');
  expect(pc.log).toEqual([
    ['track', mic], ['direction', 'sendrecv'], ['answer', 'answer-to-reoffer-2'],
    ['direction', 'recvonly'], ['answer', 'answer-to-reoffer-3'], ['track', null],
  ]);
});

it('reports a failed renegotiation and still lets the next press through', async () => {
  (startCameraWebRTC as jest.Mock).mockResolvedValue(answered);
  const opening = openCameraSession('hh', 'cam', () => false);
  await tick();
  MockPC.last.gather();
  const session = await opening;
  (renegotiateCameraWebRTC as jest.Mock).mockRejectedValueOnce(new Error('Session not found'));
  await expect(session.talk({ kind: 'audio' } as never)).rejects.toThrow('Session not found');
  await expect(session.talk(null)).resolves.toBeUndefined();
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
