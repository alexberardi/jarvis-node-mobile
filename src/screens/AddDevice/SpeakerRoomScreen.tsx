import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Text, TextInput, useTheme } from 'react-native-paper';

import { updateNode } from '../../api/nodeApi';
import { createRoom, listRooms } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { Problem, SetupScreen } from '../../components/SetupScreen';
import type { DevicesStackParamList } from '../../navigation/types';
import { detailOf } from '../../services/deviceSetup';

type Props = NativeStackScreenProps<DevicesStackParamList, 'SpeakerRoom'>;

/** Offered beside the home's own rooms; one is made only when it is picked. */
const COMMON_ROOMS = ['Kitchen', 'Living room', 'Bedroom', 'Office'];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** SpeakerRoomScreen is "Where is it?" (jarvis-server docs/SIMPLE-SETUP.md, Speaker 2 of 2). */
const SpeakerRoomScreen = ({ navigation, route }: Props) => {
  const { nodeId } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const rooms = useQuery({ queryKey: ['rooms', hh], queryFn: () => listRooms(hh), enabled: !!hh });
  const [room, setRoom] = useState('');
  const [adding, setAdding] = useState(false);
  const [newRoom, setNewRoom] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const own = (rooms.data ?? []).map((r) => r.name);
  const names = [...own];
  for (const n of [...added, ...COMMON_ROOMS]) if (!names.some((x) => same(x, n))) names.push(n);

  const addRoom = () => {
    const name = newRoom.trim();
    if (!name) return;
    const known = names.find((n) => same(n, name));
    if (!known) setAdded((a) => [...a, name]);
    setRoom(known ?? name);
    setNewRoom('');
    setAdding(false);
  };

  const done = async () => {
    setBusy(true);
    setError('');
    try {
      if (!own.some((n) => same(n, room))) {
        await createRoom(hh, { name: room });
        await qc.invalidateQueries({ queryKey: ['rooms', hh] });
      }
      await updateNode(nodeId, { room, name: `${room} speaker` });
      void qc.invalidateQueries({ queryKey: ['nodes', hh] });
      void qc.invalidateQueries({ queryKey: ['smartHomeConfig', hh] });
      navigation.popToTop();
    } catch (err) {
      setError(detailOf(err));
      setBusy(false);
    }
  };

  return (
    <SetupScreen
      step="Jarvis speaker · 2 of 2"
      title="Where is it?"
      intro="So “turn on the lights” means the lights in that room."
      testID="speaker-room"
      footer={<Button mode="contained" testID="speaker-room-done" disabled={!room || busy} loading={busy} onPress={() => void done()}>Done</Button>}
    >
      {rooms.isLoading ? <ActivityIndicator /> : rooms.isError ? (
        <Problem testID="speaker-room-error" say="Couldn't load your rooms." onPress={() => void rooms.refetch()} />
      ) : (
        <View style={styles.chips}>
          {names.map((n) => (
            <Chip key={n} testID={`speaker-room-${n}`} selected={same(room, n)} showSelectedCheck disabled={busy}
              accessibilityState={{ selected: same(room, n), disabled: busy }} onPress={() => setRoom(n)}>
              {n}
            </Chip>
          ))}
          {!adding && <Chip icon="plus" testID="speaker-room-new" disabled={busy} onPress={() => setAdding(true)}>New room</Chip>}
        </View>
      )}
      {adding && (
        <View style={styles.row}>
          <TextInput mode="outlined" dense autoFocus label="New room" value={newRoom} onChangeText={setNewRoom} style={styles.flex}
            autoCapitalize="sentences" onSubmitEditing={addRoom} testID="speaker-room-new-name" />
          <Button mode="contained-tonal" disabled={!newRoom.trim()} onPress={addRoom} testID="speaker-room-add">Add</Button>
        </View>
      )}
      <Card mode="contained">
        <Card.Content>
          <Text>Say <Text style={styles.bold}>“Hey Jarvis, hello”</Text> to it now.</Text>
          <Text variant="bodySmall" style={muted}>It answers once it has finished starting, usually within a minute.</Text>
        </Card.Content>
      </Card>
      {!!error && <Problem testID="speaker-room-failed" say="Couldn't save the room." onPress={() => void done()} />}
      <Advanced summary="The speaker's id" testID="speaker-room-advanced">
        <Text variant="bodySmall" style={muted} selectable>Speaker id: {nodeId}</Text>
        {!!error && <Text variant="bodySmall" style={muted}>Error: {error}</Text>}
      </Advanced>
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  bold: { fontWeight: 'bold' },
});

export default SpeakerRoomScreen;
