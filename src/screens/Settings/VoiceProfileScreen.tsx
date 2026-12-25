/**
 * Your voice (SIMPLE-SETUP N4, mockup PhoneVoice): teach Jarvis your voice by reading 3
 * sentences on a speaker or a family computer. The phone only starts the recording; the node's
 * (or agent's) own mic records, because a profile built on phone audio scores poorly against
 * the stationary mic at runtime. Every flow here orchestrates the picked node via the server.
 *
 * Flow:
 * 1. Check if a profile exists and list the online speakers and computers ("Recording on")
 * 2. Start → 3 takes (varied prompts) on the picked node, one sentence at a time
 * 3. Advanced: samples, test match, add one, re-record all, delete, the recognition note
 *
 * A computer records only when it is set to "The whole family" (capabilities.who_uses, N3);
 * a "just me" computer answers as its signed-in person, and the server answers 409 for it.
 */

import { useNavigation } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Card, Chip, Icon, Text } from 'react-native-paper';

import { useAuth } from '../../auth/AuthContext';
import { HelpIcon } from '../../components/HelpIcon';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import { helpCopy } from '../../copy/help';
import { useThemePreference } from '../../theme/ThemeProvider';
import {
  deleteVoiceProfile,
  getNodeEnrollmentResult,
  getVoiceProfileStatus,
  startNodeEnrollment,
  startNodeVerification,
} from '../../api/voiceProfileApi';
import { listNodes, type NodeInfo } from '../../api/nodeApi';
import { NodeKindIcon } from '../../components/NodeKindIcon';
import { isDesktopAgent, nodeDisplayName } from '../../utils/nodeKind';

// --- Types ---

type Phase =
  | 'loading'
  | 'idle'             // no profile enrolled
  | 'enrolled'         // profile exists
  | 'awaiting_node'    // node is recording + uploading; polling for result
  | 'deleting';

// Multi-take wizard state. When non-null, we're mid-wizard — each take is
// a full round-trip (mobile → CC → MQTT → node TTS + record + upload →
// mobile poll). Null while recording means a verification is running.
type MultiTakeContext = {
  totalTakes: number;
  currentTake: number; // 0-indexed
  node: NodeInfo;
};

const TARGET_TAKES = 3;

// Deliberately avoid "Hey Jarvis" / wake-word phrasing — when read aloud
// near a node mic during enrollment, any wake-word substring would
// trigger the wake detector and conflict with the enrollment recording.
//
// The 3-take wizard uses prompts with deliberately varied prosody —
// command/question/statement. ECAPA is text-independent but reading the
// same sentence 3 times produces a tight centroid around one prosodic
// pattern; varied prompts force varied intonation, widening the centroid
// so everyday speech (which spans all these patterns) matches reliably.
const ENROLLMENT_PROMPTS: string[] = [
  // 1. Commands — flat-then-emphatic prosody
  "Please set a timer for five minutes, then remind me to check the oven. Also, what's the weather like tomorrow morning?",
  // 2. Questions — rising intonation at the end of each clause
  "Can you tell me what's on my calendar today? Are there any reminders for this afternoon? And how long until sunset?",
  // 3. Casual statements — declarative, calmer pace
  "I'm thinking about ordering something light for dinner tonight, maybe a salad or a sandwich. Tomorrow I'd like to start the day a bit earlier.",
];

const VERIFY_NODE_PROMPT =
  "What's the weather like this weekend? Also, can you set a reminder for tomorrow at noon?";

// Per-take poll deadline. Each cycle is ~10s (TTS cue + 8s record + upload),
// so 60s gives generous slack for network/disk variance.
const POLL_DEADLINE_MS = 60_000;
const POLL_INTERVAL_MS = 1_000;
const NODE_ENROLLMENT_DURATION_S = 8.0;
const NODE_VERIFICATION_DURATION_S = 5.0;

/** A speaker always records; a computer only when the whole family uses it (N3). */
const canRecord = (node: NodeInfo) => !isDesktopAgent(node) || node.capabilities?.who_uses === 'family';

/** The server's own words for a refused start (a 409 says why), else the fallback. */
const startError = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? fallback;

const listening = (node: NodeInfo) => {
  const name = nodeDisplayName(node, 'node');
  return isDesktopAgent(node) ? `${name} is listening…` : `The ${name} speaker is listening…`;
};

// --- Component ---

const VoiceProfileScreen = () => {
  const navigation = useNavigation();
  const { state: authState } = useAuth();
  const { paperTheme } = useThemePreference();
  const colors = paperTheme.colors;

  const householdId = authState.activeHouseholdId;

  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ matched: boolean; confidence: number } | null>(null);
  const [sampleCount, setSampleCount] = useState(0);
  // Household's voice.recognition_enabled (off by default; enrolling does not
  // turn it on). null = unknown (older server that doesn't report it).
  const [recognitionEnabled, setRecognitionEnabled] = useState<boolean | null>(null);

  // Multi-take wizard state. Null when not in a wizard.
  // Mirrored in a ref so async polling closures can read the latest value
  // without being trapped in a stale snapshot from before setMultiTake
  // re-rendered.
  const [multiTake, setMultiTake] = useState<MultiTakeContext | null>(null);
  const multiTakeRef = useRef<MultiTakeContext | null>(null);
  useEffect(() => {
    multiTakeRef.current = multiTake;
  }, [multiTake]);

  // "Recording on": the online speakers and computers, and the one picked.
  const [nodes, setNodes] = useState<NodeInfo[]>([]);
  const [picked, setPicked] = useState<NodeInfo | null>(null);
  const [nodeRequestId, setNodeRequestId] = useState<string | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollDeadlineRef = useRef<number>(0);

  // --- Lifecycle ---

  useEffect(() => {
    if (householdId) {
      checkStatus();
      loadNodes();
    }
    return () => {
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);

  const clearTimers = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  // --- API calls ---

  const checkStatus = useCallback(async () => {
    if (!householdId) return;
    setPhase('loading');
    setError(null);
    try {
      const status = await getVoiceProfileStatus(householdId);
      setSampleCount(status.sample_count);
      setRecognitionEnabled(
        typeof status.recognition_enabled === 'boolean' ? status.recognition_enabled : null,
      );
      setPhase(status.has_profile ? 'enrolled' : 'idle');
    } catch (e) {
      console.error('[VoiceProfile] status check failed:', e);
      setError('Could not check your voice profile.');
      setPhase('idle');
    }
  }, [householdId]);

  const loadNodes = useCallback(async () => {
    if (!householdId) return;
    try {
      // Only online ones: an offline speaker can't record.
      const online = (await listNodes(householdId)).filter((n) => n.online);
      setNodes(online);
      setPicked(online.find(canRecord) ?? null);
    } catch (e) {
      console.error('[VoiceProfile] listNodes failed:', e);
      setError('Could not load your speakers and computers.');
      setNodes([]);
    }
  }, [householdId]);

  // --- Multi-take node-mic enrollment ---

  /**
   * Trigger one node enrollment cycle for the current take in the
   * wizard. Reads context from the ref so it can be safely re-invoked
   * after `currentTake` increments without dependency-array churn.
   */
  const triggerCurrentNodeTake = useCallback(async () => {
    const ctx = multiTakeRef.current;
    if (!ctx || !householdId) return;
    setError(null);
    setPhase('awaiting_node');
    const prompt =
      ENROLLMENT_PROMPTS[ctx.currentTake % ENROLLMENT_PROMPTS.length];
    const stopWizard = () => {
      multiTakeRef.current = null;
      setMultiTake(null);
      setPhase(sampleCount > 0 ? 'enrolled' : 'idle');
    };
    try {
      const { request_id } = await startNodeEnrollment(
        ctx.node.node_id,
        prompt,
        NODE_ENROLLMENT_DURATION_S,
      );
      setNodeRequestId(request_id);

      pollDeadlineRef.current = Date.now() + POLL_DEADLINE_MS;
      pollRef.current = setInterval(async () => {
        if (Date.now() > pollDeadlineRef.current) {
          clearTimers();
          setError(`${nodeDisplayName(ctx.node, 'The speaker')} didn't report back in time. Try again.`);
          stopWizard();
          return;
        }
        try {
          const result = await getNodeEnrollmentResult(request_id);
          if (result === null) return; // still pending
          clearTimers();
          if (!result.success) {
            setError(`That recording didn't work: ${result.error || 'unknown error'}`);
            stopWizard();
            return;
          }

          // Successful take. Pull fresh count so the UI reflects what
          // whisper actually stored (auto-allocated indices can differ
          // from currentTake when the user added samples piecemeal).
          try {
            const status = await getVoiceProfileStatus(householdId);
            setSampleCount(status.sample_count);
          } catch (statusErr) {
            console.warn('[VoiceProfile] post-take status refresh failed:', statusErr);
          }

          const live = multiTakeRef.current;
          if (!live) return; // user cancelled mid-poll
          const nextTake = live.currentTake + 1;
          if (nextTake >= live.totalTakes) {
            multiTakeRef.current = null;
            setMultiTake(null);
            setPhase('enrolled');
          } else {
            const advanced = { ...live, currentTake: nextTake };
            multiTakeRef.current = advanced;
            setMultiTake(advanced);
            // Kick off the next take immediately.
            await triggerCurrentNodeTake();
          }
        } catch (e) {
          console.error('[VoiceProfile] poll failed:', e);
          // transient errors — keep polling until deadline
        }
      }, POLL_INTERVAL_MS);
    } catch (e) {
      console.error('[VoiceProfile] startNodeEnrollment failed:', e);
      setError(startError(e, `Could not start recording on ${nodeDisplayName(ctx.node, 'that speaker')}.`));
      stopWizard();
    }
  }, [householdId, sampleCount]);

  /**
   * Begin a multi-take wizard on the given node.
   * - clearExisting=true → wipes any prior profile so the new takes form
   *   a fresh centroid (used for "Re-record all").
   * - totalTakes=1 with clearExisting=false → "Add one more sample".
   */
  const startMultiTakeNodeWizard = useCallback(
    async (node: NodeInfo, totalTakes: number, clearExisting: boolean) => {
      if (!householdId) return;
      setError(null);
      setTestResult(null);
      if (clearExisting) {
        setPhase('deleting');
        try {
          await deleteVoiceProfile(householdId);
          setSampleCount(0);
        } catch (e) {
          console.error('[VoiceProfile] clear-before-wizard failed:', e);
          setError('Could not clear your old samples. Try again.');
          setPhase('enrolled');
          return;
        }
      }
      const ctx: MultiTakeContext = { totalTakes, currentTake: 0, node };
      multiTakeRef.current = ctx;
      setMultiTake(ctx);
      await triggerCurrentNodeTake();
    },
    [householdId, triggerCurrentNodeTake],
  );

  const startNodeVerifyFlow = useCallback(async (node: NodeInfo) => {
    if (!householdId) return;
    setError(null);
    setTestResult(null);
    setPhase('awaiting_node');
    try {
      const { request_id } = await startNodeVerification(
        node.node_id,
        VERIFY_NODE_PROMPT,
        NODE_VERIFICATION_DURATION_S,
      );
      setNodeRequestId(request_id);

      pollDeadlineRef.current = Date.now() + POLL_DEADLINE_MS;
      pollRef.current = setInterval(async () => {
        if (Date.now() > pollDeadlineRef.current) {
          clearTimers();
          setError(`${nodeDisplayName(node, 'The speaker')} didn't report back in time. Try again.`);
          setPhase('enrolled');
          return;
        }
        try {
          const result = await getNodeEnrollmentResult(request_id);
          if (result === null) return;
          clearTimers();
          if (result.success) {
            setTestResult({
              matched: result.matched ?? false,
              confidence: Math.round((result.confidence ?? 0) * 100),
            });
          } else {
            setError(`The test didn't work: ${result.error || 'unknown error'}`);
          }
          setPhase('enrolled');
        } catch (e) {
          console.error('[VoiceProfile] verify poll failed:', e);
        }
      }, POLL_INTERVAL_MS);
    } catch (e) {
      console.error('[VoiceProfile] startNodeVerification failed:', e);
      setError(startError(e, `Could not start a test on ${nodeDisplayName(node, 'that speaker')}.`));
      setPhase('enrolled');
    }
  }, [householdId]);

  const cancelNodeFlow = useCallback(() => {
    clearTimers();
    multiTakeRef.current = null;
    setMultiTake(null);
    setNodeRequestId(null);
    setError(null);
    setPhase(sampleCount > 0 ? 'enrolled' : 'idle');
  }, [sampleCount]);

  const handleDelete = useCallback(() => {
    Alert.alert(
      'Delete your voice profile?',
      'Jarvis will stop knowing your voice. You can teach it again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (!householdId) return;
            setPhase('deleting');
            try {
              await deleteVoiceProfile(householdId);
              setSampleCount(0);
              setTestResult(null);
              setPhase('idle');
            } catch (e) {
              console.error('[VoiceProfile] delete failed:', e);
              setError('Delete failed.');
              setPhase('enrolled');
            }
          },
        },
      ],
    );
  }, [householdId]);

  // --- Render ---

  if (phase === 'loading') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Appbar.Header>
          <Appbar.BackAction onPress={() => navigation.goBack()} />
          <Appbar.Content title="Your voice" />
        </Appbar.Header>
        <View style={styles.loading}>
          <ActivityIndicator size="large" />
        </View>
      </View>
    );
  }

  const recording = phase === 'awaiting_node';
  const busy = recording || phase === 'deleting';
  const verifying = recording && !multiTake;
  const enrolled = phase === 'enrolled' || (phase === 'deleting' && sampleCount > 0);
  const sentence = verifying
    ? VERIFY_NODE_PROMPT
    : ENROLLMENT_PROMPTS[(multiTake?.currentTake ?? 0) % ENROLLMENT_PROMPTS.length];
  const stepLine = verifying
    ? 'Testing your voice'
    : multiTake
      ? `Sentence ${multiTake.currentTake + 1} of ${multiTake.totalTakes}`
      : enrolled
        ? null
        : `Sentence 1 of ${TARGET_TAKES}`;
  const justMe = nodes.filter((n) => !canRecord(n));
  const muted = { color: colors.onSurfaceVariant };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Your voice" />
      </Appbar.Header>

      <ScrollView contentContainerStyle={styles.content} testID="voice-screen">
        {stepLine && (
          <Text variant="bodyMedium" style={muted} testID="voice-step">
            {stepLine}
          </Text>
        )}
        <Text variant="headlineMedium" style={styles.heading}>
          Teach Jarvis your voice
        </Text>
        {enrolled && !recording ? (
          <View testID="voice-enrolled">
            <Text variant="titleMedium">Jarvis knows your voice</Text>
            <Text variant="bodyLarge" style={muted}>
              It can tell you apart from the rest of your home. To test it or start over, open
              Advanced.
            </Text>
          </View>
        ) : (
          <Text variant="bodyLarge" style={muted} testID={recording ? undefined : 'voice-idle'}>
            Stand near the speaker you picked and read this out loud in your normal voice. It
            records there, so it learns how you sound in that room.
          </Text>
        )}

        <View style={styles.group}>
          <Text variant="labelLarge">Recording on</Text>
          {nodes.length === 0 ? (
            <Text variant="bodyMedium" style={muted}>
              No speaker or computer is online. Turn one on, then come back here.
            </Text>
          ) : (
            <View style={styles.chips}>
              {nodes.map((node) => (
                <Chip
                  key={node.node_id}
                  testID={`voice-target-${node.node_id}`}
                  selected={picked?.node_id === node.node_id}
                  showSelectedOverlay
                  showSelectedCheck={false}
                  disabled={busy || !canRecord(node)}
                  onPress={() => setPicked(node)}
                  icon={({ size, color }) => (
                    <NodeKindIcon node={node} size={size} color={color} testID={`voice-target-kind-${node.node_id}`} />
                  )}
                >
                  {nodeDisplayName(node, 'Unnamed')}
                </Chip>
              ))}
            </View>
          )}
          {justMe.map((node) => (
            <Text key={node.node_id} variant="bodySmall" style={muted}>
              {`${nodeDisplayName(node, 'This computer')} answers as the person signed in to it. To record voices on it, choose The whole family in its settings.`}
            </Text>
          ))}
        </View>

        {(!enrolled || recording) && (
          <Card mode="contained" style={{ backgroundColor: colors.surfaceVariant }}>
            <Card.Content>
              <Text variant="headlineSmall" style={styles.sentence} testID="voice-sentence">
                {`“${sentence}”`}
              </Text>
            </Card.Content>
          </Card>
        )}

        {error && (
          <Text variant="bodyMedium" style={{ color: colors.error }} testID="voice-error">
            {error}
          </Text>
        )}

        {recording && picked ? (
          <>
            <View
              style={[styles.listening, { borderColor: colors.primary, backgroundColor: colors.primaryContainer }]}
              testID="voice-listening"
            >
              <Icon source="microphone" size={28} color={colors.primary} />
              <Text variant="titleSmall" style={{ color: colors.primary, flex: 1 }}>
                {listening(multiTake?.node ?? picked)}
              </Text>
              <ActivityIndicator size="small" />
            </View>
            <Button mode="outlined" icon="stop" onPress={cancelNodeFlow} testID="voice-cancel">
              Stop
            </Button>
          </>
        ) : (
          !enrolled &&
          picked && (
            <Button
              mode="contained"
              icon="microphone"
              disabled={busy}
              onPress={() => startMultiTakeNodeWizard(picked, TARGET_TAKES, false)}
              testID="voice-start-enrollment"
            >
              Start
            </Button>
          )
        )}

        <ScreenAdvanced id="voice">
          {recognitionEnabled === false && (
            <View
              testID="voice-recognition-off-notice"
              style={[styles.notice, { backgroundColor: colors.secondaryContainer }]}
            >
              <Text variant="titleSmall" style={{ color: colors.onSecondaryContainer }}>
                {helpCopy.voiceProfile.recognitionOffTitle}
              </Text>
              <Text variant="bodySmall" style={{ color: colors.onSecondaryContainer }}>
                {helpCopy.voiceProfile.recognitionOff}
              </Text>
            </View>
          )}
          <Text variant="bodyMedium" testID="voice-sample-count">
            {sampleCount === 1 ? '1 sample recorded' : `${sampleCount} samples recorded`}
          </Text>
          {testResult && (
            <View style={styles.row} testID="voice-test-result">
              <Text variant="bodyMedium" style={{ color: testResult.matched ? colors.primary : colors.error }}>
                {testResult.matched
                  ? `Matched, ${testResult.confidence}% confidence`
                  : 'No match. Add a sample or re-record all.'}
              </Text>
              <HelpIcon text={helpCopy.voiceProfile.confidenceAnchor} size={16} />
            </View>
          )}
          {recording && nodeRequestId && (
            <Text variant="bodySmall" style={muted}>
              Request ID: {nodeRequestId.substring(0, 8)}
            </Text>
          )}
          {sampleCount > 0 && (
            <>
              <View style={styles.row}>
                <Button
                  mode="outlined"
                  icon="microphone"
                  disabled={busy || !picked}
                  onPress={() => picked && startNodeVerifyFlow(picked)}
                  style={{ flex: 1 }}
                  testID="voice-test"
                >
                  Test match
                </Button>
                <HelpIcon text={helpCopy.voiceProfile.testMatch} size={16} />
              </View>
              <Button
                mode="outlined"
                icon="plus"
                disabled={busy || !picked}
                onPress={() => picked && startMultiTakeNodeWizard(picked, 1, false)}
              >
                Add one more sample
              </Button>
              <Button
                mode="outlined"
                icon="refresh"
                disabled={busy || !picked}
                onPress={() => picked && startMultiTakeNodeWizard(picked, TARGET_TAKES, true)}
              >
                Re-record all {TARGET_TAKES}
              </Button>
              <Button mode="text" icon="delete" textColor={colors.error} disabled={busy} onPress={handleDelete}>
                Delete profile
              </Button>
            </>
          )}
        </ScreenAdvanced>

        <View style={styles.foot}>
          <Text variant="bodySmall" style={[muted, styles.center]}>
            Your voice stays on your home’s Jarvis. On a Jarvis computer you can also do this right on
            its screen.
          </Text>
          <Button mode="text" onPress={() => navigation.goBack()} testID="voice-later">
            {enrolled ? 'Done' : 'Do this later'}
          </Button>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 24, gap: 16 },
  heading: { fontWeight: '600' },
  group: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sentence: { fontWeight: '600', lineHeight: 32 },
  listening: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderWidth: 2,
    borderRadius: 14,
  },
  notice: { padding: 12, borderRadius: 12, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  foot: { alignItems: 'center', gap: 6, marginTop: 8 },
  center: { textAlign: 'center' },
});

export default VoiceProfileScreen;
