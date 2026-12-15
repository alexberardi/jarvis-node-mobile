import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Image, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Button, Icon, Text, TextInput, useTheme } from 'react-native-paper';

import { LiveError, LiveInput, LiveState, liveControl, streamLive } from '../../api/liveApi';
import { useAuth } from '../../auth/AuthContext';
import { useKeyboardLift } from '../../hooks/useKeyboardLift';
import { InboxStackParamList } from '../../navigation/types';

type LiveRoute = RouteProp<InboxStackParamList, 'LiveView'>;

interface Frame {
  uri: string;
  width: number;
  height: number;
}

const messageOf = (err: unknown, fallback: string): string => {
  if (err instanceof LiveError) return err.message;
  const d = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof d === 'string' && d ? d : fallback;
};

/**
 * LiveViewScreen shows an errand working in Jarvis's own browser (jarvis-server ALWAYS-ON.md G5,
 * slice 4): its member and household admins watch; one of them takes it over (Jarvis waits at
 * its next step), taps and types in the page, and hands it back. The web's LiveViewPage, for
 * touch: a tap is a click, typing goes through a text field.
 */
const LiveViewScreen = () => {
  const { params } = useRoute<LiveRoute>();
  const navigation = useNavigation();
  const theme = useTheme();
  const { state: auth } = useAuth();
  const hh = auth.activeHouseholdId ?? '';
  const me = auth.user?.id;
  const id = params.workflowId;
  // What the errand waits on the member for (a sign-in, a robot check), until they hand it back.
  const [handOff, setHandOff] = useState(params.handOff);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [live, setLive] = useState<LiveState>({ watchers: [], held_by: null });
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const shown = useRef({ width: 0, height: 0 }); // the frame on screen, in points
  const screenRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  // The screen doesn't scroll while you hold the page (a drag on it would scroll, not click), so
  // while the keyboard is up it does, padded by the keyboard, and shows the keys and Hand back.
  const keyboard = useKeyboardLift(screenRef);
  useEffect(() => {
    if (keyboard > 0) scrollRef.current?.scrollToEnd();
  }, [keyboard]);

  useEffect(() => {
    if (!hh || !id) return;
    const ctl = new AbortController();
    setError(null);
    streamLive(
      hh,
      id,
      (e) => {
        if (e.kind === 'frame') setFrame({ uri: `data:image/jpeg;base64,${e.jpeg}`, width: e.width, height: e.height });
        else if (e.kind === 'state') setLive({ watchers: e.watchers, held_by: e.held_by });
        else setEnded(true);
      },
      ctl.signal,
    )
      .then(() => {
        if (!ctl.signal.aborted) setEnded(true);
      })
      .catch((err) => {
        if (!ctl.signal.aborted) setError(messageOf(err, "Couldn't open the live view."));
      });
    return () => ctl.abort();
  }, [hh, id, attempt]);

  const mine = live.held_by != null && live.held_by.user_id === me;
  const send = (input: LiveInput) =>
    liveControl(hh, id, input).catch((err) => setNotice(messageOf(err, "That didn't reach the page.")));

  const control = async (op: 'take_over' | 'hand_back') => {
    setBusy(true);
    try {
      const r = await liveControl(hh, id, { op });
      if (op === 'take_over') setNotice('You have control. Jarvis waits at its next step.');
      else {
        setHandOff(undefined);
        setNotice(r.resumed ? 'Handed back. Jarvis carries on.' : 'Handed back.');
      }
    } catch (err) {
      setNotice(messageOf(err, op === 'take_over' ? "Couldn't take it over." : "Couldn't hand it back."));
    } finally {
      setBusy(false);
    }
  };

  // A point on the shown frame, in the page's CSS pixels.
  const at = (e: GestureResponderEvent) => {
    const { width, height } = shown.current;
    if (!frame || width === 0) return { x: 0, y: 0 };
    return {
      x: (e.nativeEvent.locationX / width) * frame.width,
      y: (e.nativeEvent.locationY / height) * frame.height,
    };
  };
  const scroll = (dy: number) => {
    if (!frame) return;
    void send({ op: 'wheel', x: frame.width / 2, y: frame.height / 2, delta_x: 0, delta_y: dy });
  };
  const typeIt = () => {
    if (!typed) return;
    void send({ op: 'text', text: typed });
    setTyped('');
  };

  const admins = live.watchers.filter((w) => w.admin && w.user_id !== me);
  const meAdmin = live.watchers.find((w) => w.user_id === me)?.admin;
  const holder = live.held_by;
  const status = holder
    ? mine
      ? 'You have control. Tap and type in the page; Jarvis waits until you hand it back.'
      : `${holder.name} has taken it over. Jarvis waits until they hand it back.`
    : handOff
      ? `Paused: ${handOff}. Take over, do it in the page, then hand it back and Jarvis carries on.`
      : 'Jarvis is working. Take over to do a step yourself.';
  const muted = theme.colors.onSurfaceVariant;

  return (
    <View ref={screenRef} style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Icon source="arrow-left" size={24} color={theme.colors.onSurface} />
          <Text variant="bodyLarge" style={{ color: theme.colors.onSurface, marginLeft: 8 }}>
            Back
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: 48 + keyboard }]}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!mine || keyboard > 0}
      >
        <Text variant="titleLarge" style={styles.title}>
          Live view
        </Text>
        {params.title ? (
          <Text variant="bodyMedium" style={{ color: muted, marginBottom: 12 }}>
            {params.title}
          </Text>
        ) : null}

        {error ? (
          <View style={styles.block} testID="live-error">
            <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
              {error}
            </Text>
            <Button mode="outlined" onPress={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          </View>
        ) : ended ? (
          <View style={styles.block} testID="live-ended">
            <Text variant="bodyMedium">The errand closed its page. Its result is in your inbox.</Text>
          </View>
        ) : (
          <>
            {admins.length > 0 && !meAdmin ? (
              <View
                style={[styles.banner, { backgroundColor: theme.colors.secondaryContainer }]}
                accessibilityLiveRegion="polite"
              >
                <Icon source="eye-outline" size={18} color={theme.colors.onSecondaryContainer} />
                <Text variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer, flex: 1, marginLeft: 8 }}>
                  {admins.map((a) => a.name).join(', ')} (household admin) {admins.length > 1 ? 'are' : 'is'} watching.
                </Text>
              </View>
            ) : null}
            {meAdmin ? (
              <Text variant="bodySmall" style={{ color: muted, marginBottom: 8 }}>
                The member sees that you're watching; it's in the activity log.
              </Text>
            ) : null}

            <Text variant="bodyMedium" style={{ marginBottom: 12 }} accessibilityLiveRegion="polite" testID="live-status">
              {status}
            </Text>

            {frame ? (
              <Pressable
                testID="live-frame"
                accessibilityRole={mine ? 'button' : 'image'}
                accessibilityLabel={mine ? 'The errand page, under your control: tap to click' : "The errand's page"}
                disabled={!mine}
                onPressIn={(e) => void send({ op: 'mouse_down', ...at(e) })}
                onPressOut={(e) => void send({ op: 'mouse_up', ...at(e) })}
                onLayout={(e) => {
                  shown.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height };
                }}
                style={[
                  styles.frame,
                  { aspectRatio: frame.width / frame.height, borderColor: mine ? theme.colors.primary : theme.colors.outlineVariant },
                ]}
              >
                <Image source={{ uri: frame.uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
              </Pressable>
            ) : (
              <View style={[styles.frame, styles.waiting, { borderColor: theme.colors.outlineVariant }]}>
                <Text variant="bodyMedium" style={{ color: muted }}>
                  Waiting for the page…
                </Text>
              </View>
            )}

            {mine ? (
              <View style={styles.block}>
                <TextInput
                  mode="outlined"
                  label="Type into the page"
                  accessibilityLabel="Type into the page"
                  value={typed}
                  onChangeText={setTyped}
                  onSubmitEditing={typeIt}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="send"
                  right={<TextInput.Icon icon="send" onPress={typeIt} accessibilityLabel="Type it" />}
                />
                <View style={styles.row}>
                  <Button compact mode="outlined" onPress={() => void send({ op: 'key', key: 'Enter' })}>
                    Enter
                  </Button>
                  <Button compact mode="outlined" onPress={() => void send({ op: 'key', key: 'Backspace' })}>
                    Backspace
                  </Button>
                  <Button compact mode="outlined" icon="chevron-up" onPress={() => scroll(-400)} accessibilityLabel="Scroll up">
                    Up
                  </Button>
                  <Button compact mode="outlined" icon="chevron-down" onPress={() => scroll(400)} accessibilityLabel="Scroll down">
                    Down
                  </Button>
                </View>
              </View>
            ) : null}

            <View style={styles.block}>
              {mine ? (
                <Button mode="contained" icon="hand-back-left-outline" loading={busy} disabled={busy} onPress={() => void control('hand_back')}>
                  Hand back
                </Button>
              ) : (
                <Button mode="outlined" icon="hand-back-right-outline" loading={busy} disabled={busy || holder != null} onPress={() => void control('take_over')}>
                  Take over
                </Button>
              )}
            </View>
            {notice ? (
              <Text variant="bodySmall" style={{ color: muted, marginTop: 8 }} accessibilityLiveRegion="polite" testID="live-notice">
                {notice}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 12 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44 },
  content: { padding: 16, paddingBottom: 48 },
  title: { fontWeight: 'bold' },
  banner: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 8, marginBottom: 12 },
  frame: { width: '100%', borderWidth: 2, borderRadius: 8, overflow: 'hidden' },
  waiting: { height: 240, alignItems: 'center', justifyContent: 'center' },
  block: { marginTop: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
});

export default LiveViewScreen;
