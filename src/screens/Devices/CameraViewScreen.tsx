import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Video, ResizeMode } from 'expo-av';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Chip, Text, useTheme } from 'react-native-paper';
import InCallManager from 'react-native-incall-manager';
import { MediaStreamTrack, RTCView, mediaDevices } from 'react-native-webrtc';

import { startCameraStream, stopCameraStream, getCameraStreamUrl } from '../../api/cameraApi';
import { useAuth } from '../../auth/AuthContext';
import CameraWatchDialog from '../../components/CameraWatchDialog';
import type { DevicesStackParamList } from '../../navigation/types';
import { events, openCameraSession, type CameraSession } from '../../services/cameraWebRTC';

type Props = NativeStackScreenProps<DevicesStackParamList, 'CameraView'>;

/** How long the peer may take to connect once cc has answered before the view falls back to HLS (D9). */
export const CONNECT_LIMIT_MS = 6000;

/**
 * CameraViewScreen plays a camera live over WebRTC with its sound and hold to talk (jarvis-server
 * docs/cc/camera-webrtc.md D1, D4, D9). When WebRTC can't connect (away from home without a TURN
 * server, an older server), it falls back to HLS by itself: a few seconds behind, no talking.
 */
const CameraViewScreen = ({ navigation, route }: Props) => {
  const { deviceId, householdId, deviceName } = route.params;
  const theme = useTheme();
  const [mode, setMode] = useState<'webrtc' | 'hls'>('webrtc');
  const [watch, setWatch] = useState(false);
  const { state: auth } = useAuth();
  const isAdmin = auth.households.find((h) => h.id === householdId)?.role === 'admin';

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title={deviceName} />
        {isAdmin && <Appbar.Action icon="tune-variant" accessibilityLabel="What Jarvis watches for" onPress={() => setWatch(true)} testID="camera-watch-open" />}
      </Appbar.Header>
      {mode === 'webrtc' ? (
        <WebRTCView householdId={householdId} deviceId={deviceId} onFallback={() => setMode('hls')} />
      ) : (
        <HlsView householdId={householdId} deviceId={deviceId} />
      )}
      {isAdmin && <CameraWatchDialog visible={watch} householdId={householdId} deviceId={deviceId} onDismiss={() => setWatch(false)} />}
    </View>
  );
};

type Phase = { kind: 'connecting' } | { kind: 'live' } | { kind: 'failed'; message: string };

const LOST = 'The connection to the camera was lost.';
const UNREACHABLE = "Couldn't reach Jarvis. Check your connection and try again.";
const NO_ANSWER = "The camera didn't answer. Check that it's on and connected to the network.";
// The server's detail is developer text ("Timed out waiting for node response"); the phone writes its own words.
const refusedMessage = (status?: number) => (status === 504 ? NO_ANSWER : "Couldn't open the camera.");

function WebRTCView({ householdId, deviceId, onFallback }: { householdId: string; deviceId: string; onFallback: () => void }) {
  const theme = useTheme();
  const [session, setSession] = useState<CameraSession | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'connecting' });
  const [attempt, setAttempt] = useState(0);
  const fallback = useRef(onFallback);
  fallback.current = onFallback;

  // WebRTC sets the phone up like a call, which plays to the earpiece; a camera plays on the
  // loudspeaker (headphones and Bluetooth still win), like a video call.
  useEffect(() => {
    InCallManager.start({ media: 'video' });
    return () => InCallManager.stop();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let opened: CameraSession | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const giveUp = () => {
      if (cancelled) return;
      cancelled = true;
      opened?.close();
      fallback.current();
    };
    openCameraSession(householdId, deviceId, () => cancelled)
      .then((s) => {
        opened = s;
        setSession(s);
        let live = false;
        const onState = () => {
          const state = s.pc.connectionState;
          if (state === 'connected' && !live) {
            live = true;
            clearTimeout(timer);
            setPhase({ kind: 'live' });
          } else if (state === 'failed') {
            if (live) setPhase({ kind: 'failed', message: LOST });
            else giveUp();
          }
        };
        events(s.pc).addEventListener('connectionstatechange', onState);
        timer = setTimeout(() => { if (!live) giveUp(); }, CONNECT_LIMIT_MS);
        onState();
      })
      .catch((err) => {
        const status: number | undefined = err?.response?.status;
        // cc answered, so the camera itself failed (off, unreachable) and HLS would fail the same
        // way, only slower; 404/405 is a server without WebRTC, no answer may be a WebRTC-only block.
        if (!status || status === 404 || status === 405) return giveUp();
        if (!cancelled) setPhase({ kind: 'failed', message: refusedMessage(err.response.status) });
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      opened?.close();
      setSession(null);
      setPhase({ kind: 'connecting' });
    };
  }, [householdId, deviceId, attempt]);

  return (
    <View style={styles.content}>
      <View style={styles.videoContainer}>
        {session && (
          <RTCView streamURL={session.stream.toURL()} objectFit="contain" style={styles.video}
            accessibilityLabel="Live video" />
        )}
        {phase.kind === 'connecting' && (
          <View style={[StyleSheet.absoluteFill, styles.centered]} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#fff" />
            <Text variant="bodyLarge" style={styles.onVideo}>Connecting to the camera…</Text>
          </View>
        )}
        {phase.kind === 'live' && <LiveChip />}
      </View>
      {phase.kind === 'failed' && (
        <View style={styles.centered}>
          <Text variant="bodyLarge" accessibilityRole="alert"
            style={{ color: theme.colors.error, textAlign: 'center', marginBottom: 16 }}>
            {phase.message}
          </Text>
          <Button mode="contained" onPress={() => setAttempt((n) => n + 1)}>Try again</Button>
        </View>
      )}
      {phase.kind === 'live' && session && session.audio !== 'none' && <Controls session={session} />}
    </View>
  );
}

/**
 * Controls are the sound toggle and, on a camera with a speaker, hold to talk (D4): the
 * microphone goes to the camera only while the button is held.
 */
function Controls({ session }: { session: CameraSession }) {
  const theme = useTheme();
  const [soundOn, setSoundOn] = useState(true);
  const [talking, setTalking] = useState(false);
  const [micError, setMicError] = useState('');
  const mic = useRef<MediaStreamTrack | null>(null);
  const held = useRef(false);

  useEffect(() => () => mic.current?.stop(), []);
  useEffect(() => {
    session.stream.getAudioTracks().forEach((t) => { t.enabled = soundOn; });
  }, [session, soundOn]);

  const start = async () => {
    if (held.current) return;
    held.current = true;
    setMicError('');
    try {
      if (!mic.current) {
        const stream = await mediaDevices.getUserMedia({ audio: true, video: false });
        mic.current = stream.getAudioTracks()[0];
      }
    } catch {
      held.current = false;
      setMicError("Jarvis can't use the microphone. Allow it in Settings, then hold to talk again.");
      return;
    }
    if (!held.current) return; // let go while the phone asked for the microphone
    try {
      await session.talk(mic.current);
      if (held.current) setTalking(true);
    } catch {
      held.current = false;
      setMicError("Couldn't start talking to the camera. Hold to talk again.");
    }
  };
  const stop = () => {
    if (!held.current) return;
    held.current = false;
    setTalking(false);
    void session.talk(null).catch(() => {});
  };

  return (
    <View style={styles.controls}>
      <View style={styles.controlRow}>
        <Button mode="outlined" icon={soundOn ? 'volume-high' : 'volume-off'} onPress={() => setSoundOn((on) => !on)}
          accessibilityRole="switch" accessibilityState={{ checked: soundOn }}>
          Sound
        </Button>
        {session.audio === 'talk' ? (
          <Button mode={talking ? 'contained' : 'outlined'} icon="microphone" style={styles.talk}
            onPressIn={() => void start()} onPressOut={stop}
            accessibilityState={{ selected: talking }} accessibilityHint="Hold to talk through the camera">
            {talking ? 'Talking' : 'Hold to talk'}
          </Button>
        ) : (
          <Text variant="bodyMedium" style={[styles.talk, { color: theme.colors.onSurfaceVariant }]}>
            Listen only: this camera has no speaker.
          </Text>
        )}
      </View>
      {!!micError && (
        <Text variant="bodyMedium" accessibilityRole="alert" style={{ color: theme.colors.error }}>{micError}</Text>
      )}
    </View>
  );
}

/** HlsView is the fallback player (D9): the camera repackaged as HLS, a few seconds behind. */
function HlsView({ householdId, deviceId }: { householdId: string; deviceId: string }) {
  const theme = useTheme();
  const { state: authState } = useAuth();
  const [phase, setPhase] = useState<'starting_stream' | 'streaming' | 'error'>('starting_stream');
  const [error, setError] = useState<string | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [streamName, setStreamName] = useState<string | null>(null);

  // Start stream on mount — CC handles credential retrieval from the node via MQTT
  useEffect(() => {
    if (phase !== 'starting_stream') return;

    startCameraStream(householdId, deviceId)
      .then((resp) => {
        setStreamName(resp.stream_name);
        setStreamUrl(getCameraStreamUrl(resp.stream_name, 'stream.m3u8'));
        setPhase('streaming');
      })
      .catch((err) => {
        setError(err?.response ? refusedMessage(err.response.status) : UNREACHABLE);
        setPhase('error');
      });
  }, [phase, householdId, deviceId]);

  // Clean up stream on unmount
  useEffect(() => {
    return () => {
      if (streamName) {
        stopCameraStream(householdId, deviceId).catch(() => {});
      }
    };
  }, [streamName, householdId, deviceId]);

  const handleRetry = () => {
    setError(null);
    setStreamUrl(null);
    setStreamName(null);
    setPhase('starting_stream');
  };

  return (
    <View style={styles.content}>
      {phase === 'starting_stream' && (
        <View style={styles.centered}>
          <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant }}>
            Connecting to the camera…
          </Text>
        </View>
      )}

      {phase === 'streaming' && streamUrl && (
        <>
          <View style={styles.videoContainer}>
            <Video
              source={{
                uri: streamUrl,
                headers: authState.accessToken
                  ? { Authorization: `Bearer ${authState.accessToken}` }
                  : undefined,
              }}
              style={styles.video}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay
              isLooping={false}
              useNativeControls={false}
            />
            <LiveChip />
          </View>
          <View style={styles.controls}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              Delayed view, talking isn't available.
            </Text>
          </View>
        </>
      )}

      {phase === 'error' && (
        <View style={styles.centered}>
          <Text
            variant="bodyLarge"
            style={{ color: theme.colors.error, textAlign: 'center', marginBottom: 16 }}
          >
            {error}
          </Text>
          <Button mode="contained" onPress={handleRetry}>
            Try again
          </Button>
        </View>
      )}
    </View>
  );
}

const LiveChip = () => (
  <View style={styles.liveIndicator}>
    <Chip icon="circle" style={{ backgroundColor: '#dcfce7' }} textStyle={{ color: '#16a34a' }}>
      Live
    </Chip>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 },
  videoContainer: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1 },
  onVideo: { color: '#fff' },
  liveIndicator: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
  controls: { padding: 16, gap: 8 },
  controlRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  talk: { flex: 1 },
});

export default CameraViewScreen;
