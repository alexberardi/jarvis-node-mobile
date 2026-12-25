import Slider from '@react-native-community/slider';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Card, Chip, Dialog, Portal, Text, TextInput, useTheme } from 'react-native-paper';

import { getNodeConfigValues, listNodes, playTestSound, updateNode, updateNodeConfig, type NodeInfo } from '../../api/nodeApi';
import { listRooms } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import { Problem } from '../../components/SetupScreen';
import type { DevicesStackParamList } from '../../navigation/types';
import { pageTitleStyle } from '../../theme';
import { NO_ROOM, speakerRoom, speakerStatus, speakerTitle } from '../../utils/speakers';

type Props = NativeStackScreenProps<DevicesStackParamList, 'Speaker'>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * SpeakerScreen is one Jarvis speaker's page (jarvis-server docs/SIMPLE-SETUP.md, simple setup
 * 5b, mockup PhoneSpeaker): how it is doing, its volume, a test sound that starts quiet (N5), its
 * room and name, and its technical bits under Advanced. The web's twin is `SpeakerPage.tsx`.
 */
const SpeakerScreen = ({ navigation, route }: Props) => {
  const { nodeId } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const hh = useAuth().state.activeHouseholdId ?? '';
  const nodes = useQuery({
    queryKey: ['nodes', hh],
    queryFn: () => listNodes(hh),
    enabled: !!hh,
    staleTime: 30_000,
  });
  const node = nodes.data?.find((n) => n.node_id === nodeId);
  const [changing, setChanging] = useState(false);

  const header = (
    <Appbar.Header>
      <Appbar.BackAction onPress={() => navigation.goBack()} />
      <Appbar.Content title={node ? speakerTitle(node) : 'Speaker'} titleStyle={pageTitleStyle(theme)} />
    </Appbar.Header>
  );

  let body: React.ReactNode;
  if (nodes.isLoading) {
    body = <ActivityIndicator style={styles.loading} />;
  } else if (nodes.isError) {
    body = <Problem testID="speaker-load-error" say="Couldn't load this speaker." onPress={() => void nodes.refetch()} />;
  } else if (!node) {
    body = (
      <Text variant="bodyLarge" testID="speaker-not-found" style={muted}>
        This speaker isn't in your home any more. It may have been removed.
      </Text>
    );
  } else {
    body = (
      <>
        <Text variant="bodyLarge" testID="speaker-status" style={node.online ? muted : { color: theme.colors.error }}>
          {speakerStatus(node)}
        </Text>
        <Card mode="outlined">
          <Card.Content style={styles.card}>
            <Volume node={node} />
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text variant="titleMedium">Room</Text>
                <Text variant="bodyMedium" style={muted} testID="speaker-room">{speakerRoom(node) ?? NO_ROOM}</Text>
              </View>
              <Button mode="outlined" testID="speaker-change" onPress={() => setChanging(true)}>Change</Button>
            </View>
          </Card.Content>
        </Card>
        <ScreenAdvanced id="speaker">
          <Text variant="bodySmall" style={muted} selectable>Speaker id: {node.node_id}</Text>
          <Text variant="bodySmall" style={muted}>
            Wake word sensitivity, the microphone, its encryption key, and removing it are on its full settings page.
          </Text>
          <Button
            mode="outlined"
            icon="cog-outline"
            testID="speaker-settings"
            onPress={() => navigation.getParent()?.navigate('HouseholdTab', { screen: 'NodeDetail', params: { nodeId }, initial: false })}
          >
            Open its full settings
          </Button>
        </ScreenAdvanced>
        {changing && <ChangeDialog node={node} householdId={hh} onClose={() => setChanging(false)} />}
      </>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {header}
      <ScrollView contentContainerStyle={styles.content} testID="speaker-screen">{body}</ScrollView>
    </View>
  );
};

/** Volume is the speaker's volume slider (saved when let go) and its test sound. */
const Volume = ({ node }: { node: NodeInfo }) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  // The node answers with its settings, volume included, only while it is online.
  const cfg = useQuery({
    queryKey: ['node-config', node.node_id],
    queryFn: () => getNodeConfigValues(node.node_id),
    enabled: node.online,
    retry: false,
  });
  const current = typeof cfg.data?.volume_percent === 'number' ? cfg.data.volume_percent : null;
  // drag is the slider while it moves, until the speaker has the new volume.
  const [drag, setDrag] = useState<number | null>(null);
  const value = drag ?? current;
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState<{ text: string; problem: boolean } | null>(null);

  const commit = async (v: number) => {
    const next = Math.round(v);
    setDrag(next);
    if (next === current) {
      setDrag(null);
      return;
    }
    setSaving(true);
    setNote(null);
    try {
      await updateNodeConfig(node.node_id, { volume_percent: next });
      await cfg.refetch();
    } catch {
      setNote({ text: "Couldn't change the volume. Check that the speaker is on, then try again.", problem: true });
    } finally {
      setDrag(null);
      setSaving(false);
    }
  };

  const test = async () => {
    setPlaying(true);
    setNote(null);
    try {
      await playTestSound(node.node_id);
      setNote({ text: 'Playing a test sound. It starts quiet.', problem: false });
    } catch {
      setNote({ text: "Couldn't play the test sound. Check that the speaker is on, then try again.", problem: true });
    } finally {
      setPlaying(false);
    }
  };

  return (
    <View style={styles.volume}>
      <View style={styles.row}>
        <Text variant="titleMedium" style={styles.flex}>Volume</Text>
        {value !== null && <Text variant="bodyMedium" style={muted} testID="speaker-volume-value">{value}%</Text>}
      </View>
      {!node.online ? (
        <Text variant="bodySmall" style={muted}>The volume can be changed once the speaker is back online.</Text>
      ) : value === null ? (
        <Text variant="bodySmall" style={muted} testID="speaker-volume-unknown">
          {cfg.isLoading ? 'Asking the speaker…' : cfg.isError ? "Couldn't reach the speaker to read its volume. Try again in a minute." : "This speaker doesn't let Jarvis set its volume."}
        </Text>
      ) : (
        <Slider
          testID="speaker-volume"
          accessibilityLabel="Volume"
          minimumValue={0}
          maximumValue={100}
          step={5}
          value={value}
          disabled={saving}
          onValueChange={(v) => setDrag(Math.round(v))}
          onSlidingComplete={(v) => void commit(v)}
          minimumTrackTintColor={theme.colors.primary}
          thumbTintColor={theme.colors.primary}
        />
      )}
      <Button
        mode="contained-tonal"
        icon="volume-high"
        testID="speaker-test-sound"
        loading={playing}
        disabled={!node.online || playing}
        onPress={() => void test()}
        style={styles.start}
      >
        Test sound
      </Button>
      {!!note && (
        <Text variant="bodySmall" testID="speaker-note" style={note.problem ? { color: theme.colors.error } : muted}>
          {note.text}
        </Text>
      )}
    </View>
  );
};

/** ChangeDialog moves the speaker to another room and renames it, in one go. */
const ChangeDialog = ({ node, householdId, onClose }: { node: NodeInfo; householdId: string; onClose: () => void }) => {
  const theme = useTheme();
  const qc = useQueryClient();
  const rooms = useQuery({ queryKey: ['rooms', householdId], queryFn: () => listRooms(householdId), enabled: !!householdId });
  const [name, setName] = useState(speakerTitle(node));
  const [room, setRoom] = useState(speakerRoom(node) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const names = (rooms.data ?? []).map((r) => r.name);
  if (room && !names.some((n) => same(n, room))) names.unshift(room);

  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      await updateNode(node.node_id, { name: name.trim(), room: room.trim() });
      await qc.invalidateQueries({ queryKey: ['nodes', householdId] });
      onClose();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <Portal>
      <Dialog visible onDismiss={busy ? undefined : onClose} testID="speaker-change-dialog">
        <Dialog.Title>Name and room</Dialog.Title>
        <Dialog.Content style={styles.dialog}>
          <TextInput mode="outlined" label="Name" value={name} onChangeText={setName} autoCapitalize="sentences" testID="speaker-change-name" />
          <Text variant="titleSmall">Room</Text>
          {rooms.isLoading ? <ActivityIndicator /> : (
            <View style={styles.chips}>
              {names.map((n) => (
                <Chip key={n} testID={`speaker-change-room-${n}`} selected={same(room, n)} showSelectedCheck disabled={busy}
                  accessibilityState={{ selected: same(room, n), disabled: busy }} onPress={() => setRoom(n)}>
                  {n}
                </Chip>
              ))}
            </View>
          )}
          {rooms.isError && <Text variant="bodySmall" style={{ color: theme.colors.error }}>Couldn't load your rooms.</Text>}
          {error && <Text variant="bodySmall" testID="speaker-change-error" style={{ color: theme.colors.error }}>Couldn't save. Try again.</Text>}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onClose} disabled={busy} testID="speaker-change-cancel">Cancel</Button>
          <Button onPress={() => void save()} loading={busy} disabled={busy || !name.trim() || !room.trim()} testID="speaker-change-save">Save</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  loading: { marginTop: 32 },
  card: { gap: 20 },
  volume: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  start: { alignSelf: 'flex-start' },
  dialog: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default SpeakerScreen;
