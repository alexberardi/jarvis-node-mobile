import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, IconButton, Text, useTheme } from 'react-native-paper';

import { commandLabel, isKnownTile, packageSize, type BoardTile as Tile, type PackageTileEntry } from '../../api/boardsApi';
import { runRoutineNow } from '../../api/routineApi';
import { controlDevice, getDeviceState } from '../../api/smartHomeApi';
import { usePlayback, usePlaybackControl } from '../../hooks/usePlayback';
import { DOMAIN_ICONS } from '../../screens/Devices/DevicesScreen';
import type { Routine } from '../../types/Routine';
import type { DeviceListItem, DeviceState, Room } from '../../types/SmartHome';
import { describeState } from '../DeviceRow';
import DoorbellTile from './DoorbellTile';
import InboxTile from './InboxTile';
import DeviceChartTile from './DeviceChartTile';
import PackageTile from './PackageTile';

/** Tiles poll their state this often while Home is on screen and the app is in front (Q10). */
export const TILE_POLL_MS = 15_000;

const TOGGLES = new Set(['light', 'switch', 'fan', 'input_boolean']);

export type TapAction =
  | { kind: 'control'; action: string }
  | { kind: 'panel' }
  | { kind: 'camera' };

/**
 * What a tap on a device tile does (Q4): the obvious action, else the full controls.
 * A lock never unlocks from a tap, and climate always opens its panel.
 */
export function tapAction(device: Pick<DeviceListItem, 'domain' | 'supported_actions'>, state: DeviceState | undefined): TapAction {
  const s = (state?.state ?? null) as Record<string, unknown> | null;
  const raw = typeof s?.state === 'string' ? s.state : null;
  switch (device.domain) {
    case 'camera':
      return { kind: 'camera' };
    case 'scene':
      return { kind: 'control', action: device.supported_actions?.[0]?.button_action ?? 'turn_on' };
    case 'cover':
      if (raw === 'open' || raw === 'opening') return { kind: 'control', action: 'close_cover' };
      if (raw === 'closed' || raw === 'closing') return { kind: 'control', action: 'open_cover' };
      return { kind: 'panel' };
    default:
      if (TOGGLES.has(device.domain) && (raw === 'on' || raw === 'off')) {
        return { kind: 'control', action: raw === 'on' ? 'turn_off' : 'turn_on' };
      }
      return { kind: 'panel' };
  }
}

export interface TileContext {
  householdId: string;
  /** The board shown: a device chart's larger view asks for its data. */
  boardId?: string;
  /** Home is on screen and the app is in front: poll. */
  live: boolean;
  devices: Map<string, DeviceListItem>;
  routines: Map<string, Routine>;
  rooms: Map<string, Room>;
  /** False until the lists have loaded: a missing ref then means loading, not Removed. */
  loaded: boolean;
  notify: (msg: string) => void;
  openDevice: (d: DeviceListItem) => void;
  openCamera: (d: DeviceListItem) => void;
  openNowPlaying: () => void;
  /** The board's package tiles' data (tile-data), and how to ask for it again. */
  packages?: PackageTileEntry[];
  refreshPackages?: () => void;
}

const stateKey = (hh: string, id: string) => ['deviceState', hh, id];

const Frame: React.FC<{
  tile: Tile;
  testID: string;
  active?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  label: string;
  children: React.ReactNode;
}> = ({ tile, testID, active, onPress, onLongPress, label, children }) => {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.tile,
        tile.size === 'large' && styles.large,
        {
          backgroundColor: active ? theme.colors.secondaryContainer : theme.colors.elevation.level2,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {children}
    </Pressable>
  );
};

const Body: React.FC<{ icon: string; title: string; sub?: string; active?: boolean; busy?: boolean }> = ({
  icon, title, sub, active, busy,
}) => {
  const theme = useTheme();
  const color = active ? theme.colors.primary : theme.colors.onSurfaceVariant;
  return (
    <>
      <View style={styles.iconRow}>
        <Icon source={icon} size={24} color={color} />
        {busy && <ActivityIndicator size={14} />}
      </View>
      <View>
        <Text variant="titleSmall" numberOfLines={1}>{title}</Text>
        {!!sub && (
          <Text variant="bodySmall" numberOfLines={1} style={{ color: active ? theme.colors.primary : theme.colors.onSurfaceVariant }}>
            {sub}
          </Text>
        )}
      </View>
    </>
  );
};

const DeviceTile: React.FC<{ tile: Tile; ctx: TileContext; device: DeviceListItem; testID: string }> = ({ tile, ctx, device, testID }) => {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const key = stateKey(ctx.householdId, device.id);
  const needsState = device.is_controllable && device.domain !== 'scene' && device.domain !== 'camera';
  const { data, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: () => getDeviceState(ctx.householdId, device.id),
    staleTime: 30_000,
    retry: 0,
    enabled: needsState,
    refetchInterval: ctx.live ? TILE_POLL_MS : false,
  });
  const described = needsState && !isLoading && !isError ? describeState(device.domain, data) : null;
  const sub = device.domain === 'scene'
    ? 'Scene'
    : device.domain === 'camera'
      ? 'Live view'
      : !needsState ? undefined : isLoading ? 'Checking…' : described?.label ?? 'Not responding';
  const active = described?.on === true;

  const tap = async () => {
    const a = tapAction(device, data);
    if (a.kind === 'camera') return ctx.openCamera(device);
    if (a.kind === 'panel') return ctx.openDevice(device);
    setBusy(true);
    try {
      const r = await controlDevice(ctx.householdId, device.id, a.action);
      if (!r.success) ctx.notify(r.error || `${device.name} didn't respond`);
      else if (device.domain === 'scene') ctx.notify(`${device.name} on`);
    } catch (e) {
      ctx.notify(e instanceof Error ? e.message : `${device.name} didn't respond`);
    } finally {
      setBusy(false);
      if (needsState) qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <Frame tile={tile} testID={testID} active={active} onPress={tap} onLongPress={() => ctx.openDevice(device)} label={`${device.name}, ${sub ?? ''}`}>
      <Body icon={DOMAIN_ICONS[device.domain] ?? 'devices'} title={device.name} sub={sub} active={active} busy={busy} />
    </Frame>
  );
};

const RoutineTile: React.FC<{ tile: Tile; ctx: TileContext; routine: Routine; testID: string }> = ({ tile, ctx, routine, testID }) => {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await runRoutineNow(ctx.householdId, routine.id);
      ctx.notify(r.status === 'success' ? `${routine.name} ran` : r.message || `${routine.name}: ${r.status}`);
    } catch (e) {
      ctx.notify(e instanceof Error ? e.message : `${routine.name} failed`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Frame tile={tile} testID={testID} onPress={run} label={`Run ${routine.name}`}>
      <Body icon="playlist-play" title={routine.name} sub={busy ? 'Running…' : 'Routine'} busy={busy} />
    </Frame>
  );
};

const ROOM_TOGGLES = new Set(['light', 'switch', 'fan']);

const RoomTile: React.FC<{ tile: Tile; ctx: TileContext; room: Room; testID: string }> = ({ tile, ctx, room, testID }) => {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const targets = [...ctx.devices.values()].filter(
    (d) => d.room_id === room.id && d.is_controllable && ROOM_TOGGLES.has(d.domain),
  );
  const states = useQueries({
    queries: targets.map((d) => ({
      queryKey: stateKey(ctx.householdId, d.id),
      queryFn: () => getDeviceState(ctx.householdId, d.id),
      staleTime: 30_000,
      retry: 0,
      refetchInterval: ctx.live ? TILE_POLL_MS : (false as const),
    })),
  });
  const on = states.filter((q, i) => describeState(targets[i].domain, q.data).on === true).length;
  const allOff = async () => {
    if (on === 0) return ctx.notify(`Nothing on in ${room.name}`);
    setBusy(true);
    try {
      await Promise.all(targets.map((d) => controlDevice(d.household_id, d.id, 'turn_off')));
      ctx.notify(`${room.name}: all off`);
    } catch (e) {
      ctx.notify(e instanceof Error ? e.message : 'Some devices did not respond');
    } finally {
      setBusy(false);
      targets.forEach((d) => qc.invalidateQueries({ queryKey: stateKey(ctx.householdId, d.id) }));
    }
  };
  return (
    <Frame tile={tile} testID={testID} active={on > 0} onPress={allOff} label={`${room.name}, ${on} on. Tap for all off`}>
      <Body icon="door" title={room.name} sub={on > 0 ? `${on} on · tap for All off` : 'All off'} active={on > 0} busy={busy} />
    </Frame>
  );
};

const NowPlayingTile: React.FC<{ tile: Tile; ctx: TileContext; testID: string }> = ({ tile, ctx, testID }) => {
  const theme = useTheme();
  const { data } = usePlayback();
  const control = usePlaybackControl();
  const p = data?.[0];
  if (!p) {
    return (
      <Frame tile={tile} testID={testID} label="Nothing playing">
        <Body icon="music-note-off" title="Nothing playing" sub="Now playing" />
      </Frame>
    );
  }
  const playing = p.state.state === 'playing';
  const can = (a: string) => p.state.actions.includes(a);
  return (
    <Frame tile={tile} testID={testID} active={playing} onPress={ctx.openNowPlaying} label={`${p.state.media_title} on ${p.node_name}`}>
      <View style={styles.npRow}>
        <View style={{ flex: 1 }}>
          <Body icon="music" title={p.state.media_title || p.name} sub={[p.state.media_artist, p.node_name].filter(Boolean).join(' · ')} active={playing} />
        </View>
        {can(playing ? 'pause' : 'play') && (
          <IconButton
            testID={`${testID}-playpause`}
            icon={playing ? 'pause' : 'play'}
            iconColor={theme.colors.primary}
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            onPress={() => control.mutate({ node_id: p.node_id, action: playing ? 'pause' : 'play' })}
          />
        )}
      </View>
    </Frame>
  );
};

/** A tile whose device, routine or room no longer exists (the server never cascades). */
const RemovedTile: React.FC<{ tile: Tile; testID: string; onRemove?: () => void }> = ({ tile, testID, onRemove }) => (
  <Frame tile={tile} testID={testID} onPress={onRemove} label={onRemove ? 'Removed. Tap to delete this tile' : 'Removed'}>
    <Body icon="help-circle-outline" title="Removed" sub={onRemove ? 'Tap to delete' : `This ${tile.type} is gone`} />
  </Frame>
);

/**
 * A tile type this app doesn't know, from a newer server. It is not "Removed": it works on newer
 * apps, so it offers no delete (removing it is still possible in Arrange).
 */
const NewerAppTile: React.FC<{ tile: Tile; testID: string }> = ({ tile, testID }) => (
  <Frame tile={tile} testID={testID} label="Needs a newer app">
    <Body icon="update" title="Needs a newer app" sub="Update Jarvis to see this tile" />
  </Frame>
);

/** One tile in normal (non-Arrange) mode. */
const BoardTile: React.FC<{ tile: Tile; ctx: TileContext; testID: string; onRemove?: () => void; pkg?: PackageTileEntry; index?: number }> = ({
  tile, ctx, testID, onRemove, pkg, index = 0,
}) => {
  const theme = useTheme();
  if (!isKnownTile(tile)) return <NewerAppTile tile={tile} testID={testID} />;
  if (tile.type === 'heading') {
    return (
      <Text testID={testID} variant="titleMedium" style={[styles.heading, { color: theme.colors.onSurfaceVariant }]}>
        {tile.text}
      </Text>
    );
  }
  if (tile.type === 'now_playing') return <NowPlayingTile tile={tile} ctx={ctx} testID={testID} />;
  if (tile.type === 'package') {
    // A broken or uninstalled package tile shows why and never offers to delete itself (P8).
    return (
      <PackageTile tile={tile} size={packageSize(tile, pkg)} entry={pkg} testID={testID} notify={ctx.notify}
        refresh={ctx.refreshPackages ?? (() => {})} />
    );
  }
  if (tile.type === 'inbox') return <InboxTile tile={tile} entry={pkg} testID={testID} />;
  if (tile.type === 'doorbell') return <DoorbellTile tile={tile} entry={pkg} name={tileTitle(tile, ctx)} testID={testID} />;
  if (tile.type === 'chart') {
    return <DeviceChartTile tile={tile} entry={pkg} householdId={ctx.householdId} boardId={ctx.boardId ?? ''} index={index} testID={testID} />;
  }
  const ref = tile.ref ?? '';
  if (tile.type === 'routine') {
    const r = ctx.routines.get(ref);
    if (r) return <RoutineTile tile={tile} ctx={ctx} routine={tile.title ? { ...r, name: tile.title } : r} testID={testID} />;
  } else if (tile.type === 'room') {
    const room = ctx.rooms.get(ref);
    if (room) return <RoomTile tile={tile} ctx={ctx} room={tile.title ? { ...room, name: tile.title } : room} testID={testID} />;
  } else {
    const d = ctx.devices.get(ref);
    // A renamed tile (Q22) uses its board name wherever it names the device, messages included.
    if (d) return <DeviceTile tile={tile} ctx={ctx} device={tile.title ? { ...d, name: tile.title } : d} testID={testID} />;
  }
  if (!ctx.loaded) {
    return (
      <Frame tile={tile} testID={testID} label="Loading">
        <Body icon="dots-horizontal" title="…" />
      </Frame>
    );
  }
  return <RemovedTile tile={tile} testID={testID} onRemove={onRemove} />;
};

/** How a tile reads in Arrange mode and in the Add tile list: its name on the board (Q22), else its own. */
export const tileTitle = (tile: Tile, ctx: Pick<TileContext, 'devices' | 'routines' | 'rooms' | 'packages'>): string => {
  const own = ownTitle(tile, ctx);
  // A tile whose item is gone keeps reading "Removed": the board name no longer means anything.
  return tile.title && own !== 'Removed' && own !== 'Needs a newer app' ? tile.title : own;
};

/** The tile's name before any rename on the board. */
export const ownTitle = (tile: Tile, ctx: Pick<TileContext, 'devices' | 'routines' | 'rooms' | 'packages'>): string => {
  if (!isKnownTile(tile)) return 'Needs a newer app';
  switch (tile.type) {
    case 'heading':
      return tile.text ?? '';
    case 'now_playing':
      return 'Now playing';
    case 'inbox':
      return tile.priority === 'high' ? 'Alerts' : 'Inbox';
    case 'doorbell':
      return ctx.devices.get(tile.ref ?? '')?.name ?? 'Removed';
    case 'package':
      return ctx.packages?.find((p) => p.ref === tile.ref)?.title ?? commandLabel((tile.ref ?? '').split('.')[0]);
    case 'chart': {
      const names = (tile.series ?? []).map((s) => ctx.devices.get(s.device)?.name ?? 'Removed');
      if (names.length === 0) return 'Chart';
      return names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`;
    }
    case 'routine':
      return ctx.routines.get(tile.ref ?? '')?.name ?? 'Removed';
    case 'room':
      return ctx.rooms.get(tile.ref ?? '')?.name ?? 'Removed';
    default:
      return ctx.devices.get(tile.ref ?? '')?.name ?? 'Removed';
  }
};

export const tileIcon = (tile: Tile, ctx: Pick<TileContext, 'devices'>): string => {
  if (!isKnownTile(tile)) return 'update';
  switch (tile.type) {
    case 'heading':
      return 'format-header-pound';
    case 'now_playing':
      return 'music';
    case 'package':
      return 'puzzle-outline';
    case 'chart':
      return 'chart-line';
    case 'inbox':
      return tile.priority === 'high' ? 'bell-ring-outline' : 'inbox-outline';
    case 'doorbell':
      return 'bell-ring-outline';
    case 'routine':
      return 'playlist-play';
    case 'room':
      return 'door';
    default:
      return DOMAIN_ICONS[ctx.devices.get(tile.ref ?? '')?.domain ?? ''] ?? 'devices';
  }
};

const styles = StyleSheet.create({
  tile: { flex: 1, minHeight: 96, borderRadius: 16, padding: 12, justifyContent: 'space-between' },
  large: { minHeight: 200 },
  iconRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { paddingTop: 12, paddingHorizontal: 4, fontWeight: '600' },
  npRow: { flex: 1, flexDirection: 'row', alignItems: 'flex-end' },
});

export default BoardTile;
