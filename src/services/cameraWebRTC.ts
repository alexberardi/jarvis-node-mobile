import { MediaStream, MediaStreamTrack, RTCPeerConnection } from 'react-native-webrtc';

import { startCameraWebRTC, stopCameraWebRTC } from '../api/cameraApi';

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

/** What the camera's sound allows (the answer's audio direction, camera-webrtc W6): talk (it has a speaker), listen only, or nothing. */
export type CameraAudio = 'talk' | 'listen' | 'none';

export interface CameraSession {
  pc: RTCPeerConnection;
  /** The camera's video and sound. */
  stream: MediaStream;
  audio: CameraAudio;
  /** Sends a microphone track to the camera's speaker, or stops sending (null): hold to talk sends nothing while up. */
  talk: (track: MediaStreamTrack | null) => Promise<void>;
  /** Ends the view: the server's session, then the peer. Safe to call more than once. */
  close: () => void;
}

/**
 * openCameraSession watches a camera over WebRTC (jarvis-server docs/cc/camera-webrtc.md D1, D2):
 * receive-only video and a two-way audio m-line (talk-back silent until used), its offer posted
 * once ICE gathering is complete (no trickle), then cc's answer. isCancelled is checked after
 * each wait; a cancelled or failed open ends whatever it started.
 */
export async function openCameraSession(
  householdId: string,
  deviceId: string,
  isCancelled: () => boolean,
): Promise<CameraSession> {
  const pc = new RTCPeerConnection();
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
    const sound = pc.addTransceiver('audio', { direction: 'sendrecv' });
    events(pc).addEventListener('track', (e) => {
      if (e.track) stream.addTrack(e.track);
    });
    await pc.setLocalDescription(await pc.createOffer({}));
    await gathered(pc);
    cancelled();
    const res = await startCameraWebRTC(householdId, deviceId, pc.localDescription!.sdp);
    session = res.session;
    cancelled();
    await pc.setRemoteDescription({ type: 'answer', sdp: res.answer });
    cancelled();
    const dir = sound.currentDirection;
    const audio: CameraAudio = dir === 'sendrecv' ? 'talk' : dir === 'recvonly' ? 'listen' : 'none';
    return { pc, stream, audio, talk: (track) => sound.sender.replaceTrack(track), close };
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
