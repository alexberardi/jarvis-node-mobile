import { MediaStream, MediaStreamTrack, RTCPeerConnection } from 'react-native-webrtc';

import { getCameraICEServers, renegotiateCameraWebRTC, startCameraWebRTC, stopCameraWebRTC } from '../api/cameraApi';

// shortcut: react-native-webrtc 124's typings import 'event-target-shim/index', which that
// package's exports map hides from TypeScript's bundler resolution, so its EventTarget methods
// are typed here. Drop it once the typings resolve (a react-native-webrtc upgrade).
interface PeerEvents {
  addEventListener(type: 'track', fn: (e: { track: MediaStreamTrack | null }) => void): void;
  addEventListener(type: 'icegatheringstatechange' | 'connectionstatechange', fn: () => void): void;
  removeEventListener(type: 'icegatheringstatechange' | 'connectionstatechange', fn: () => void): void;
}
/** events is pc's EventTarget side. */
export const events = (pc: RTCPeerConnection) => pc as unknown as PeerEvents;

/** How long ICE gathering may take before the offer goes with the candidates found so far. */
const GATHER_LIMIT_MS = 5000;

/** What the camera's sound allows (camera-webrtc W6): talk (it has a speaker), listen only, or nothing. */
export type CameraAudio = 'talk' | 'listen' | 'none';

export interface CameraSession {
  pc: RTCPeerConnection;
  /** The camera's video and sound. */
  stream: MediaStream;
  audio: CameraAudio;
  /**
   * Sends a microphone track to the camera's speaker, or stops (null). Each call renegotiates the
   * session: the talk channel exists only while Talk is held, because the native WebRTC stack
   * opens the microphone and sends whenever an audio channel can send, track or not.
   */
  talk: (track: MediaStreamTrack | null) => Promise<void>;
  /** Ends the view: the server's session, then the peer. Safe to call more than once. */
  close: () => void;
}

/**
 * openCameraSession watches a camera over WebRTC (jarvis-server docs/cc/camera-webrtc.md D1, D2):
 * receive-only video and audio, its offer posted once ICE gathering is complete (no trickle), then
 * cc's answer. Talk renegotiates (CameraSession.talk). isCancelled is checked after
 * each wait; a cancelled or failed open ends whatever it started.
 */
export async function openCameraSession(
  householdId: string,
  deviceId: string,
  isCancelled: () => boolean,
): Promise<CameraSession> {
  const iceServers = await getCameraICEServers(householdId);
  if (isCancelled()) throw new Error('cancelled');
  const pc = new RTCPeerConnection({ iceServers });
  const stream = new MediaStream();
  let session: string | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    // The session ends before the peer: a closed peer ends it on the server too, and a DELETE
    // that lost that race would 404. The server also ends a peer that just goes away.
    if (session) void stopCameraWebRTC(session).catch(() => {}).finally(() => pc.close());
    else pc.close();
  };
  const cancelled = () => {
    if (isCancelled()) throw new Error('cancelled');
  };
  try {
    pc.addTransceiver('video', { direction: 'recvonly' });
    const sound = pc.addTransceiver('audio', { direction: 'recvonly' });
    events(pc).addEventListener('track', (e) => {
      if (e.track) stream.addTrack(e.track);
    });
    await pc.setLocalDescription(await pc.createOffer({}));
    await gathered(pc);
    cancelled();
    const res = await startCameraWebRTC(householdId, deviceId, pc.localDescription!.sdp);
    session = res.session;
    const at = res.session;
    cancelled();
    await pc.setRemoteDescription({ type: 'answer', sdp: res.answer });
    cancelled();
    const audio: CameraAudio = res.speaker ? 'talk' : sound.currentDirection === 'recvonly' ? 'listen' : 'none';
    let queue = Promise.resolve();
    const talk = (track: MediaStreamTrack | null) => {
      const step = async () => {
        if (track) await sound.sender.replaceTrack(track);
        sound.direction = track ? 'sendrecv' : 'recvonly';
        await pc.setLocalDescription(await pc.createOffer({}));
        const answer = await renegotiateCameraWebRTC(at, pc.localDescription!.sdp);
        await pc.setRemoteDescription({ type: 'answer', sdp: answer });
        if (!track) await sound.sender.replaceTrack(null);
      };
      const next = queue.then(step); // a release waits for its press
      queue = next.catch(() => {});
      return next;
    };
    return { pc, stream, audio, talk, close };
  } catch (err) {
    close();
    throw err;
  }
}

function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = () => {
      clearTimeout(timer);
      events(pc).removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, GATHER_LIMIT_MS);
    events(pc).addEventListener('icegatheringstatechange', check);
  });
}
