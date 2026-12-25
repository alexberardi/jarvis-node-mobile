import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Chip,
  Divider,
  FAB,
  List,
  Text,
  useTheme,
} from 'react-native-paper';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  getSmartHomeConfig,
  listDevices,
  listRooms,
  pollDeviceList,
  requestDeviceList,
} from '../../api/smartHomeApi';
import { listNodes, type NodeInfo } from '../../api/nodeApi';
import { useAuth } from '../../auth/AuthContext';
import type { DeviceListItem, ExternalDeviceItem, Room } from '../../types/SmartHome';
import type { DevicesStackParamList } from '../../navigation/types';
import { pageTitleStyle } from '../../theme';
import DeviceRow from '../../components/DeviceRow';
import { NO_ROOM, speakerRoom, speakerStatus, speakersOf, speakerTitle } from '../../utils/speakers';

type Nav = NativeStackNavigationProp<DevicesStackParamList>;

export const DOMAIN_ICONS: Record<string, string> = {
  light: 'lightbulb-outline',
  switch: 'power-plug-outline',
  fan: 'fan',
  cover: 'window-shutter',
  lock: 'lock-outline',
  climate: 'thermostat',
  vacuum: 'robot-vacuum',
  scene: 'palette-outline',
  script: 'script-outline',
  media_player: 'speaker',
  kettle: 'kettle',
  washer: 'washing-machine',
  dryer: 'tumble-dryer',
  dishwasher: 'dishwasher',
};

interface DeviceGroup {
  title: string;
  key: string;
  devices: DeviceListItem[];
  speakers: NodeInfo[];
}

interface ExternalDeviceGroup {
  title: string;
  key: string;
  devices: ExternalDeviceItem[];
  speakers: NodeInfo[];
}

const NO_ROOM_KEY = '__unassigned';

/**
 * Puts the household's Jarvis speakers into the room groups (simple setup 5b, PhoneDevices):
 * a speaker joins the group whose room has its room's name, a room only a speaker names gets
 * its own group, and one with no room joins "No room yet", which stays last.
 */
export function placeSpeakers<G extends { title: string; key: string; speakers: NodeInfo[] }>(
  groups: G[],
  speakers: NodeInfo[],
  keyForRoom: (room: string) => string | undefined,
  empty: (title: string, key: string) => G,
): G[] {
  const out = [...groups];
  for (const n of speakers) {
    const room = speakerRoom(n);
    const key = room ? (keyForRoom(room) ?? `speaker-room:${room.toLowerCase()}`) : NO_ROOM_KEY;
    let g = out.find((x) => x.key === key);
    if (!g) {
      g = empty(room ?? NO_ROOM, key);
      out.push(g);
    }
    g.speakers.push(n);
  }
  return [
    ...out.filter((g) => g.key !== NO_ROOM_KEY).sort((a, b) => a.title.localeCompare(b.title)),
    ...out.filter((g) => g.key === NO_ROOM_KEY),
  ];
}

// ---------------------------------------------------------------------------
// External device fetching (request + poll loop)
// ---------------------------------------------------------------------------

function useExternalDevices(
  nodeId: string | undefined,
  enabled: boolean,
  isFocused: boolean,
) {
  const [devices, setDevices] = useState<ExternalDeviceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef(false);

  const fetch = useCallback(async () => {
    if (!nodeId || !enabled) return;
    abortRef.current = false;
    setLoading(true);
    setError(null);
    try {
      const { id } = await requestDeviceList(nodeId);
      let attempts = 0;
      while (attempts < 30 && !abortRef.current) {
        await new Promise((r) => setTimeout(r, 1000));
        const result = await pollDeviceList(nodeId, id);
        if (result.status === 'completed') {
          setDevices(result.devices ?? []);
          return;
        }
        if (result.status === 'failed') {
          setError(result.error_message ?? 'Failed to fetch devices');
          return;
        }
        attempts++;
      }
      if (!abortRef.current) setError('Timed out waiting for device list');
    } catch (err) {
      if (!abortRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to fetch devices');
      }
    } finally {
      if (!abortRef.current) setLoading(false);
    }
  }, [nodeId, enabled]);

  // Fetch on mount / when focused
  useEffect(() => {
    if (isFocused && enabled) fetch();
    return () => {
      abortRef.current = true;
    };
  }, [isFocused, enabled, fetch]);

  return { devices, loading, error, refetch: fetch };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const DevicesScreen = () => {
  const navigation = useNavigation<Nav>();
  const theme = useTheme();
  const { state: authState } = useAuth();
  const queryClient = useQueryClient();
  const householdId = authState.activeHouseholdId;
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [isFocused, setIsFocused] = useState(false);

  // Smart home config (tells us whether to use external devices)
  const { data: smartHomeConfig, refetch: refetchConfig } = useQuery({
    queryKey: ['smartHomeConfig', householdId],
    queryFn: () => getSmartHomeConfig(householdId!),
    enabled: !!householdId,
    staleTime: 30_000,
  });

  const useExternal = smartHomeConfig?.use_external_devices ?? false;
  const primaryNodeId = smartHomeConfig?.primary_node_id;

  // Track focus for external device fetching
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, []),
  );

  // ---- DB-backed device queries (when NOT external) ----
  const {
    data: devices,
    isLoading: devicesLoading,
    isRefetching: devicesRefetching,
    isError: devicesError,
    error: devicesQueryError,
    refetch: refetchDevices,
  } = useQuery({
    queryKey: ['devices', householdId],
    queryFn: () => listDevices(householdId!),
    enabled: !!householdId && !useExternal,
    staleTime: 30_000,
  });

  const { data: rooms } = useQuery({
    queryKey: ['rooms', householdId],
    queryFn: () => listRooms(householdId!),
    enabled: !!householdId && !useExternal,
    staleTime: 30_000,
  });

  // The household's Jarvis speakers, in their rooms beside the devices.
  const { data: nodes } = useQuery({
    queryKey: ['nodes', householdId],
    queryFn: () => listNodes(householdId!),
    enabled: !!householdId,
    staleTime: 30_000,
  });
  const speakers = speakersOf(nodes);

  // Refresh the config when the screen is focused (Settings may have changed it), and the DB
  // devices (only when not external)
  useFocusEffect(
    useCallback(() => {
      if (householdId) {
        queryClient.invalidateQueries({ queryKey: ['smartHomeConfig', householdId] });
        queryClient.invalidateQueries({ queryKey: ['nodes', householdId] });
      }
      if (householdId && !useExternal) {
        queryClient.invalidateQueries({ queryKey: ['devices', householdId] });
        queryClient.invalidateQueries({ queryKey: ['rooms', householdId] });
      }
    }, [householdId, useExternal, queryClient]),
  );

  // ---- External device fetching (when external) ----
  const {
    devices: externalDevices,
    loading: externalLoading,
    error: externalError,
    refetch: refetchExternal,
  } = useExternalDevices(primaryNodeId, useExternal, isFocused);

  // ---- Grouping logic ----

  // DB devices grouped by room
  const roomMap = new Map<string, Room>();
  rooms?.forEach((r) => roomMap.set(r.id, r));

  let dbGroups: DeviceGroup[] = [];
  if (!useExternal && devices) {
    const byRoom = new Map<string | null, DeviceListItem[]>();
    for (const d of devices) {
      const key = d.room_id;
      if (!byRoom.has(key)) byRoom.set(key, []);
      byRoom.get(key)!.push(d);
    }
    const sortedKeys = [...byRoom.keys()].sort((a, b) => {
      if (a === null) return 1;
      if (b === null) return -1;
      const nameA = roomMap.get(a)?.name ?? '';
      const nameB = roomMap.get(b)?.name ?? '';
      return nameA.localeCompare(nameB);
    });
    for (const key of sortedKeys) {
      dbGroups.push({
        title: key ? (roomMap.get(key)?.name ?? 'Unknown Room') : NO_ROOM,
        key: key ?? NO_ROOM_KEY,
        devices: byRoom.get(key)!,
        speakers: [],
      });
    }
  }
  if (!useExternal) {
    dbGroups = placeSpeakers(
      dbGroups,
      speakers,
      (room) => rooms?.find((r) => r.name.trim().toLowerCase() === room.toLowerCase())?.id,
      (title, key) => ({ title, key, devices: [], speakers: [] }),
    );
  }

  // External devices grouped by area
  let extGroups: ExternalDeviceGroup[] = [];
  if (useExternal) {
    const byArea = new Map<string, ExternalDeviceItem[]>();
    for (const d of externalDevices) {
      const area = d.area || NO_ROOM;
      if (!byArea.has(area)) byArea.set(area, []);
      byArea.get(area)!.push(d);
    }
    for (const area of byArea.keys()) {
      extGroups.push({
        title: area,
        key: area === NO_ROOM ? NO_ROOM_KEY : area,
        devices: byArea.get(area)!,
        speakers: [],
      });
    }
    extGroups = placeSpeakers(
      extGroups,
      speakers,
      (room) => [...byArea.keys()].find((a) => a !== NO_ROOM && a.toLowerCase() === room.toLowerCase()),
      (title, key) => ({ title, key, devices: [], speakers: [] }),
    );
  }

  // A Jarvis speaker's row: its status as a sentence when it is offline; it opens its page.
  const speakerRows = (list: NodeInfo[]) =>
    list.map((n) => (
      <React.Fragment key={`speaker-${n.node_id}`}>
        <List.Item
          testID={`speaker-row-${n.node_id}`}
          title={speakerTitle(n)}
          description={n.online ? 'Jarvis speaker' : `Jarvis speaker · ${speakerStatus(n)}`}
          descriptionStyle={n.online ? undefined : { color: theme.colors.error }}
          left={(props) => <List.Icon {...props} icon="speaker" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate('Speaker', { nodeId: n.node_id })}
        />
        <Divider />
      </React.Fragment>
    ));

  if (!householdId) {
    return (
      <View style={styles.centered}>
        <Text variant="bodyLarge">No household selected</Text>
      </View>
    );
  }

  // The full-screen spinner is for the first load only; a refresh keeps what is shown and
  // spins the pull indicator instead.
  const isLoading = useExternal ? externalLoading && externalDevices.length === 0 : devicesLoading;
  const refreshing = useExternal ? externalLoading : !!devicesRefetching;
  // The config first: which list to show (external or not) and which node to ask can have
  // changed since the screen loaded it (Settings, a package just installed). When it has, the
  // queries and the external fetch follow it by themselves; when not, refetch the list shown.
  const onRefresh = useCallback(async () => {
    let next = smartHomeConfig;
    try {
      next = (await refetchConfig())?.data ?? smartHomeConfig;
    } catch {
      // keep what we had
    }
    const nextExternal = next?.use_external_devices ?? false;
    if (nextExternal !== useExternal || next?.primary_node_id !== primaryNodeId) return;
    if (useExternal) {
      refetchExternal();
    } else {
      refetchDevices();
    }
  }, [smartHomeConfig, refetchConfig, useExternal, primaryNodeId, refetchExternal, refetchDevices]);
  const isEmpty =
    speakers.length === 0 &&
    (useExternal ? externalDevices.length === 0 && !externalLoading : !devices || devices.length === 0);
  // The empty and error states can be pulled too (with no list there was nothing to pull).
  const pullable = (children: React.ReactNode, testID: string) => (
    <ScrollView
      testID={testID}
      contentContainerStyle={styles.centeredScroll}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {children}
    </ScrollView>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.Content title="Devices" titleStyle={pageTitleStyle(theme)} />
        {!useExternal && (
          <Button
            icon="door"
            mode="text"
            testID="devices-rooms-button"
            onPress={() => navigation.navigate('RoomManagement')}
            style={{ marginRight: 8 }}
          >
            Rooms
          </Button>
        )}
      </Appbar.Header>

      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" />
          <Text style={styles.loadingText}>
            {useExternal ? 'Fetching devices from node...' : 'Loading devices...'}
          </Text>
        </View>
      ) : externalError && useExternal ? (
        pullable(
          <>
            <Text variant="bodyLarge" style={{ opacity: 0.6, textAlign: 'center' }}>
              {externalError}
            </Text>
            <Button mode="outlined" onPress={refetchExternal} style={{ marginTop: 16 }}>
              Retry
            </Button>
          </>,
          'devices-error',
        )
      ) : devicesError && !useExternal ? (
        pullable(
          <>
            <Text variant="bodyLarge" style={{ opacity: 0.6, textAlign: 'center', marginBottom: 12 }}>
              {devicesQueryError instanceof Error ? devicesQueryError.message : 'Failed to load devices.'}
            </Text>
            <Button mode="outlined" onPress={() => refetchDevices()}>
              Retry
            </Button>
          </>,
          'devices-error',
        )
      ) : isEmpty ? (
        pullable(
          <Text variant="bodyLarge" style={{ opacity: 0.6, textAlign: 'center' }}>
            {useExternal
              ? 'No external devices found.\nCheck your device manager and primary node settings.'
              : `No devices yet.\nTap + to add some.`}
          </Text>,
          'devices-empty',
        )
      ) : useExternal ? (
        /* ---------- External device list ---------- */
        <FlatList
          data={extGroups}
          keyExtractor={(g) => g.key}
          refreshing={refreshing}
          onRefresh={onRefresh}
          renderItem={({ item: group }) => (
            <List.Section>
              <List.Subheader>{group.title.toUpperCase()}</List.Subheader>
              {speakerRows(group.speakers)}
              {group.devices.map((device) => {
                const icon = DOMAIN_ICONS[device.domain] || 'devices';
                const subtitle = [
                  device.manufacturer,
                  device.protocol || (device.source === 'home_assistant' ? 'HA' : null),
                  device.state,
                ]
                  .filter(Boolean)
                  .join(' \u00B7 ');

                return (
                  <React.Fragment key={device.entity_id}>
                    <List.Item
                      title={device.name}
                      description={subtitle || device.entity_id}
                      left={(props) => <List.Icon {...props} icon={icon} />}
                      onPress={() =>
                        navigation.navigate('ExternalDeviceDetail', {
                          device: JSON.stringify(device),
                          householdId: householdId!,
                        })
                      }
                    />
                    <Divider />
                  </React.Fragment>
                );
              })}
            </List.Section>
          )}
        />
      ) : (
        /* ---------- DB-backed device list ---------- */
        <FlatList
          ListHeaderComponent={
            dbGroups.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roomChips}>
                {[{ key: 'all', title: 'All' }, ...dbGroups].map((g) => (
                  <Chip
                    key={g.key}
                    testID={`devices-room-${g.key}`}
                    selected={roomFilter === g.key}
                    showSelectedOverlay
                    onPress={() => setRoomFilter(g.key)}
                  >
                    {g.title}
                  </Chip>
                ))}
              </ScrollView>
            ) : null
          }
          data={roomFilter === 'all' ? dbGroups : dbGroups.filter((g) => g.key === roomFilter)}
          keyExtractor={(g) => g.key}
          refreshing={refreshing}
          onRefresh={onRefresh}
          renderItem={({ item: group }) => (
            <List.Section>
              <List.Subheader>{group.title.toUpperCase()}</List.Subheader>
              {speakerRows(group.speakers)}
              {group.devices.map((device) => (
                <React.Fragment key={device.id}>
                  <DeviceRow
                    device={device}
                    icon={DOMAIN_ICONS[device.domain] || 'devices'}
                    onPress={() =>
                      navigation.navigate('DeviceEdit', {
                        deviceId: device.id,
                        householdId: device.household_id,
                      })
                    }
                  />
                  <Divider />
                </React.Fragment>
              ))}
            </List.Section>
          )}
        />
      )}

      {/* Hide FAB in external mode */}
      {!useExternal && (
        <FAB
          icon="plus"
          accessibilityLabel="Add device"
          testID="devices-add-button"
          style={[styles.fab, { backgroundColor: theme.colors.primary }]}
          color={theme.colors.onPrimary}
          onPress={() => navigation.navigate('AddDevice')}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  roomChips: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  centeredScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  loadingText: { marginTop: 12, opacity: 0.6 },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
  },
});

export default DevicesScreen;
