import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Dialog, HelperText, Portal, RadioButton, Text, useTheme } from 'react-native-paper';

import { listDevices, listRooms, updateDevice } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced } from '../../components/SayIt';
import { Problem, SetupScreen } from '../../components/SetupScreen';
import type { DevicesStackParamList } from '../../navigation/types';
import { detailOf } from '../../services/deviceSetup';
import type { DeviceListItem } from '../../types/SmartHome';

type Props = NativeStackScreenProps<DevicesStackParamList, 'SmartHomeRooms'>;

const NO_ROOM = '';

/** SmartHomeRoomsScreen is "We sorted them into rooms" (simple setup 5a): tap a device to move it. */
const SmartHomeRoomsScreen = ({ navigation, route }: Props) => {
  const { entityIds, fromHA } = route.params;
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const devices = useQuery({ queryKey: ['devices', hh], queryFn: () => listDevices(hh), enabled: !!hh });
  const rooms = useQuery({ queryKey: ['rooms', hh], queryFn: () => listRooms(hh), enabled: !!hh });
  const [moving, setMoving] = useState<DeviceListItem | null>(null);
  const [to, setTo] = useState(NO_ROOM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const shown = (devices.data ?? []).filter((d) => entityIds.includes(d.entity_id));
  const groups = (rooms.data ?? [])
    .map((room) => ({ room, devices: shown.filter((d) => d.room_id === room.id) }))
    .filter((g) => g.devices.length > 0);
  const loose = shown.filter((d) => !groups.some((g) => g.room.id === d.room_id));
  const lit = groups.find((g) => g.devices.some((d) => d.domain === 'light'));

  const pick = (d: DeviceListItem) => {
    setMoving(d);
    setTo(d.room_id ?? NO_ROOM);
    setError('');
  };
  const move = async () => {
    if (!moving) return;
    setBusy(true);
    setError('');
    try {
      await updateDevice(hh, moving.id, { room_id: to || null });
      await qc.invalidateQueries({ queryKey: ['devices', hh] });
      setMoving(null);
    } catch (err) {
      setError(`Couldn't move it. ${detailOf(err, 'Try again.')}`);
    } finally {
      setBusy(false);
    }
  };

  const chips = (list: DeviceListItem[]) => (
    <View style={styles.chips}>
      {list.map((d) => (
        <Chip key={d.id} testID={`move-${d.entity_id}`} accessibilityLabel={`Move ${d.name}`} onPress={() => pick(d)}>{d.name}</Chip>
      ))}
    </View>
  );
  const loading = devices.isPending || rooms.isPending;
  const failed = devices.isError || rooms.isError;

  return (
    <SetupScreen
      title="We sorted them into rooms"
      intro={fromHA ? 'Using the names in Home Assistant. Tap one to move it.' : 'Tap one to move it.'}
      testID="smart-home-rooms"
      footer={<Button mode="contained" testID="rooms-looks-good" onPress={() => navigation.popToTop()}>Looks good</Button>}
    >
      {loading && <ActivityIndicator />}
      {failed && (
        <Problem testID="rooms-error" say="Couldn't load your rooms." onPress={() => { void devices.refetch(); void rooms.refetch(); }} />
      )}
      {!loading && !failed && (
        <>
          {groups.map(({ room, devices: list }) => (
            <Card key={room.id} mode="outlined" testID={`room-${room.name}`}>
              <Card.Content>
                <Text variant="titleMedium">{room.name}</Text>
                {chips(list)}
              </Card.Content>
            </Card>
          ))}
          {loose.length > 0 && (
            <Card mode="contained" testID="room-none">
              <Card.Content>
                <Text variant="titleMedium">{loose.length} without a room</Text>
                <Text variant="bodySmall" style={muted}>Jarvis can still control them by name.</Text>
                {chips(loose)}
              </Card.Content>
            </Card>
          )}
          {lit && (
            <Text testID="rooms-try-it">
              Try it: <Text style={styles.bold}>“Turn off the {lit.room.name.toLowerCase()} lights”</Text>
            </Text>
          )}
        </>
      )}

      <Advanced summary="Device ids" testID="rooms-advanced">
        {shown.map((d) => <Text key={d.id} variant="bodySmall" style={muted} selectable>{d.name}: {d.entity_id}</Text>)}
        {failed && <Text variant="bodySmall" style={muted}>Error: {detailOf(devices.error ?? rooms.error)}</Text>}
      </Advanced>

      <Portal>
        <Dialog visible={!!moving} onDismiss={() => setMoving(null)} dismissable={!busy} testID="move-dialog">
          <Dialog.Title>Move {moving?.name}</Dialog.Title>
          <Dialog.ScrollArea style={styles.scroll}>
            <ScrollView>
              <RadioButton.Group value={to} onValueChange={setTo}>
                <RadioButton.Item label="No room" value={NO_ROOM} testID="move-to-none" />
                {(rooms.data ?? []).map((r) => (
                  <RadioButton.Item key={r.id} label={r.name} value={r.id} testID={`move-to-${r.name}`} />
                ))}
              </RadioButton.Group>
            </ScrollView>
          </Dialog.ScrollArea>
          {!!error && <HelperText type="error" visible>{error}</HelperText>}
          <Dialog.Actions>
            <Button onPress={() => setMoving(null)} disabled={busy}>Cancel</Button>
            <Button onPress={() => void move()} loading={busy} disabled={busy} testID="move-save">Move</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SetupScreen>
  );
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  scroll: { maxHeight: 320, paddingHorizontal: 0 },
  bold: { fontWeight: 'bold' },
});

export default SmartHomeRoomsScreen;
