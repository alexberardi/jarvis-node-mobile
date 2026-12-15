import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Chip, Dialog, Divider, List, Modal, Portal, Text, TextInput, useTheme } from 'react-native-paper';
import Menu from '../../components/Menu';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  listDevices,
  listRooms,
  updateDevice,
  deleteDevice,
  controlDevice,
  type InputRequest,
} from '../../api/smartHomeApi';
import DeviceControlPanel from '../../components/device-controls/DeviceControlPanel';
import type { DeviceListItem, JarvisButton, Room } from '../../types/SmartHome';
import type { DevicesStackParamList } from '../../navigation/types';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import StarButton from '../../components/boards/StarButton';

type Props = NativeStackScreenProps<DevicesStackParamList, 'DeviceEdit'>;

const DeviceEditScreen = ({ navigation, route }: Props) => {
  const { deviceId, householdId } = route.params;
  const theme = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [roomMenuVisible, setRoomMenuVisible] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [inputDialog, setInputDialog] = useState<InputRequest | null>(null);
  const [inputValue, setInputValue] = useState('');

  const { data: devices, isLoading: devicesLoading } = useQuery({
    queryKey: ['devices', householdId],
    queryFn: () => listDevices(householdId),
    staleTime: 30_000,
  });

  const { data: rooms } = useQuery({
    queryKey: ['rooms', householdId],
    queryFn: () => listRooms(householdId),
    staleTime: 30_000,
  });

  const device: DeviceListItem | undefined = devices?.find(
    (d) => d.id === deviceId,
  );

  useEffect(() => {
    if (device) {
      setName(device.name);
      setRoomId(device.room_id);
    }
  }, [device]);

  const selectedRoom: Room | undefined = rooms?.find((r) => r.id === roomId);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await updateDevice(householdId, deviceId, {
        name: name.trim(),
        room_id: roomId,
      });
      queryClient.invalidateQueries({ queryKey: ['devices', householdId] });
      // Saved from the Name & room sheet: close it and stay on the device.
      setEditOpen(false);
    } catch (e) {
      // Surface the server's reason (e.g. duplicate-name 409) instead of the
      // generic axios "Request failed with status code 409".
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      Alert.alert('Error', detail || (e instanceof Error ? e.message : 'Failed to save'));
    } finally {
      setSaving(false);
    }
  }, [householdId, deviceId, name, roomId, queryClient]);

  const handleDelete = useCallback(() => {
    Alert.alert(
      'Delete Device',
      `Remove "${device?.name}" from your household? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteDevice(householdId, deviceId);
              queryClient.invalidateQueries({
                queryKey: ['devices', householdId],
              });
              navigation.goBack();
            } catch (e) {
              Alert.alert(
                'Error',
                e instanceof Error ? e.message : 'Failed to delete',
              );
            }
          },
        },
      ],
    );
  }, [householdId, deviceId, device?.name, navigation, queryClient]);

  const handleAction = useCallback(async (action: JarvisButton) => {
    if (!device) return;
    setActionLoading(action.button_action);
    try {
      const result = await controlDevice(householdId, deviceId, action.button_action);
      if (result.input_required) {
        // Device needs user input (e.g. PIN for Apple TV pairing)
        setInputDialog(result.input_required);
        setInputValue('');
      } else if (result.success) {
        setLastAction(action.button_text);
        setTimeout(() => setLastAction(null), 3000);
      } else {
        Alert.alert('Failed', result.error || `Could not ${action.button_text.toLowerCase()}`);
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to send action');
    } finally {
      setActionLoading(null);
    }
  }, [device, householdId, deviceId]);

  const handleInputSubmit = useCallback(async () => {
    if (!inputDialog || !device) return;
    setInputDialog(null);
    setActionLoading(inputDialog.follow_up_action);
    try {
      const result = await controlDevice(householdId, deviceId, inputDialog.follow_up_action, {
        session_id: inputDialog.session_id,
        pin: inputValue,
      });
      if (result.success) {
        setLastAction('Paired');
        setTimeout(() => setLastAction(null), 3000);
        // Re-fetch device state so the panel swaps the Pair affordance for the
        // real per-domain control (e.g. thermostat). AWAIT it so the "Pairing…"
        // spinner stays up until the new state is in — then the panel flips
        // straight to the thermostat with no Pair-button flash.
        await queryClient.invalidateQueries({ queryKey: ['deviceState', householdId, deviceId] });
      } else {
        Alert.alert('Pairing Failed', result.error || 'Could not complete pairing');
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Pairing failed');
    } finally {
      setActionLoading(null);
    }
  }, [inputDialog, inputValue, device, householdId, deviceId, queryClient]);

  if (devicesLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.centered}>
        <Text>Device not found</Text>
        <Button mode="text" onPress={() => navigation.goBack()}>
          Go Back
        </Button>
      </View>
    );
  }

  return (
    <KeyboardSafeView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title={device.name} />
        <View style={{ marginRight: 12 }}>
          <StarButton type={device.domain === 'scene' ? 'scene' : 'device'} refId={device.id} name={device.name} testID="device-star" />
        </View>
      </Appbar.Header>

      <ScrollView contentContainerStyle={styles.content}>
        {(device.is_controllable || device.domain === 'camera') && ( // a camera has no actions but can be watched
          <>
            <DeviceControlPanel
              householdId={householdId}
              deviceId={deviceId}
              device={device}
              fallbackActions={device.supported_actions}
              onAction={handleAction}
              actionLoading={actionLoading}
            />
            {lastAction && (
              <View style={styles.actionFeedback}>
                <Chip
                  icon="check-circle"
                  style={styles.successChip}
                  textStyle={styles.successText}
                  selectedColor="#16a34a"
                >
                  {lastAction} sent
                </Chip>
              </View>
            )}
          </>
        )}

        <View style={[styles.group, { borderColor: theme.colors.outlineVariant }]}>
          <List.Item
            testID="device-name-room-row"
            title="Name & room"
            description={`${device.name} \u00b7 ${selectedRoom?.name ?? 'Unassigned'}`}
            left={(props) => <List.Icon {...props} icon="pencil-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => setEditOpen(true)}
          />
          <Divider />
          {device.domain === 'camera' && (
            <>
              <List.Item
                testID="camera-areas-row"
                title="Areas"
                description="Where Jarvis looks for people and vehicles"
                left={(props) => <List.Icon {...props} icon="vector-polygon" />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                onPress={() => navigation.navigate('CameraAreas', { deviceId, householdId, deviceName: device.name })}
              />
              <Divider />
            </>
          )}
          <List.Accordion
            testID="device-details"
            title="Technical details"
            description={[device.protocol, device.entity_id].filter(Boolean).join(' \u00b7 ')}
            left={(props) => <List.Icon {...props} icon="information-outline" />}
          >
            <List.Item title="Entity ID" description={device.entity_id} />
            {device.protocol && (
              <List.Item title="Protocol" description={device.protocol} />
            )}
            {device.local_ip && (
              <List.Item title="Local IP" description={device.local_ip} />
            )}
            {device.mac_address && (
              <List.Item title="MAC Address" description={device.mac_address} />
            )}
            {device.cloud_id && (
              <List.Item title="Cloud ID" description={device.cloud_id} />
            )}
            {device.manufacturer && (
              <List.Item title="Manufacturer" description={device.manufacturer} />
            )}
            {device.model && (
              <List.Item title="Model" description={device.model} />
            )}
            <List.Item title="Source" description={device.source} />
          </List.Accordion>
        </View>
      </ScrollView>

      {/* Name & room, and Remove, in one sheet away from the controls */}
      <Portal>
        <Modal
          visible={editOpen}
          onDismiss={() => setEditOpen(false)}
          contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}
        >
          <Text variant="titleMedium" style={{ fontWeight: '600', marginBottom: 12 }}>Name & room</Text>
          <TextInput
            label="Device Name"
            testID="device-name-input"
            value={name}
            onChangeText={setName}
            mode="outlined"
            style={styles.input}
          />

          <Text variant="labelLarge" style={styles.label}>
            Room
          </Text>
          <Menu
            visible={roomMenuVisible}
            onDismiss={() => setRoomMenuVisible(false)}
            anchor={
              <Button
                mode="outlined"
                onPress={() => setRoomMenuVisible(true)}
                style={styles.roomButton}
              >
                {selectedRoom?.name ?? 'Unassigned'}
              </Button>
            }
          >
            <Menu.Item
              title="Unassigned"
              onPress={() => {
                setRoomId(null);
                setRoomMenuVisible(false);
              }}
            />
            <Divider />
            {rooms?.map((r) => (
              <Menu.Item
                key={r.id}
                title={r.name}
                onPress={() => {
                  setRoomId(r.id);
                  setRoomMenuVisible(false);
                }}
              />
            ))}
          </Menu>

          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}>
            Jarvis uses the name when you ask for this device by voice.
          </Text>
          <View style={styles.sheetActions}>
            <Button mode="outlined" onPress={() => setEditOpen(false)} style={{ flex: 1 }}>Cancel</Button>
            <Button
              mode="contained"
              onPress={handleSave}
              testID="device-save-button"
              loading={saving}
              disabled={saving || !name.trim()}
              style={{ flex: 1 }}
            >
              Save
            </Button>
          </View>
          <Divider style={{ marginVertical: 12 }} />
          <Button
            mode="text"
            onPress={() => {
              setEditOpen(false);
              handleDelete();
            }}
            testID="device-delete-button"
            textColor={theme.colors.error}
            style={{ alignSelf: 'flex-start' }}
          >
            Remove from household
          </Button>
        </Modal>
      </Portal>

      {/* Input dialog for device pairing (PIN entry, etc.) */}
      <Portal>
        <Dialog visible={inputDialog !== null} onDismiss={() => setInputDialog(null)}>
          <Dialog.Title>{inputDialog?.type === 'pin' ? 'Enter PIN' : 'Input Required'}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
              {inputDialog?.prompt}
            </Text>
            <TextInput
              label={inputDialog?.type === 'pin' ? 'PIN' : 'Value'}
              value={inputValue}
              onChangeText={setInputValue}
              mode="outlined"
              keyboardType={inputDialog?.type === 'pin' ? 'number-pad' : 'default'}
              autoFocus
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setInputDialog(null)}>Cancel</Button>
            <Button onPress={handleInputSubmit} disabled={!inputValue}>Submit</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  group: { marginTop: 16, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  sheet: { marginTop: 'auto', padding: 16, paddingBottom: 28, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  sheetActions: { flexDirection: 'row', gap: 8, marginTop: 16 },
  container: { flex: 1 },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  content: { padding: 16, paddingBottom: 48 },
  input: { marginBottom: 16 },
  label: { marginBottom: 8, marginTop: 8 },
  roomButton: { alignSelf: 'flex-start', marginBottom: 8 },
  divider: { marginVertical: 16 },
  saveButton: { marginTop: 8 },
  deleteButton: { marginTop: 12 },
  actionFeedback: { alignItems: 'center', marginTop: 12 },
  successChip: { backgroundColor: '#dcfce7' },
  successText: { color: '#16a34a' },
});

export default DeviceEditScreen;
