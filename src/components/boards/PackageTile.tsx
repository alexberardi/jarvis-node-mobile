import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Icon, ProgressBar, Text, useTheme } from 'react-native-paper';

import {
  commandLabel,
  countdownText,
  type BoardTile,
  type PackageTileData,
  type PackageTileEntry,
  type TileSize,
} from '../../api/boardsApi';
import { sendInteractiveCallback, type InteractiveElement } from '../../api/commandCenterApi';
import { parseServerDate } from '../../utils/serverTime';
import { formatTime } from '../../utils/time';
import { chartSummary, isChartData } from '../../charts/chartOption';
import { awaitOutcome } from '../InteractiveElementsSection';
import ChartView from './ChartView';

/** The shapes this app draws; a newer server's or package's other shape asks for an update (C5). */
const SHAPES = new Set(['value', 'list', 'status', 'chart']);

/**
 * A package's board tile (jarvis-server docs/PACKAGE-TILES.md): its data in one of the three
 * shapes core owns (value, list, status, or a notice in their place), up to two buttons that run
 * the command's callbacks like a notification's (P1) and up to two on each list row (B3), and the loading, offline, not installed and
 * error states (P5, P8). The data comes from the board's one tile-data query (BoardsScreen).
 * Packages name MaterialCommunityIcons icons, which Paper draws as they are.
 */
interface Props {
  tile: BoardTile;
  /** The size it renders at (packageSize). */
  size: TileSize;
  entry: PackageTileEntry | undefined;
  testID: string;
  notify: (msg: string) => void;
  /** Asks for the board's tile data again (after a tap, or when a countdown ends). */
  refresh: () => void;
}

const PackageTile: React.FC<Props> = ({ tile, size, entry, testID, notify, refresh }) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const box = [styles.tile, size === 'large' && styles.large, { backgroundColor: theme.colors.elevation.level2 }];
  const title = tile.title || entry?.title || tile.ref || 'Package tile';

  const problem = (line: string, icon: string, reason?: string, name = title) => (
    <View testID={testID} style={box} accessible accessibilityLabel={`${name}: ${line}`}>
      <Icon source={icon} size={24} color={theme.colors.onSurfaceVariant} />
      <View>
        <Text variant="titleSmall" numberOfLines={1}>{name}</Text>
        <Text variant="bodySmall" style={muted}>{line}</Text>
        {!!reason && <Text variant="labelSmall" numberOfLines={2} style={muted}>{reason}</Text>}
      </View>
    </View>
  );

  if (!entry || (entry.state === 'loading' && !entry.data)) {
    return (
      <View testID={testID} style={box} accessible accessibilityLabel={`${title}: loading`}>
        <ActivityIndicator size={18} style={styles.start} />
        <Text variant="titleSmall" numberOfLines={1} style={muted}>{tile.title || entry?.title || ''}</Text>
      </View>
    );
  }
  if (entry.state === 'not_installed') {
    // No node reports it now, so there is no title: the command's name stands in.
    return problem('Not installed', 'puzzle-outline', undefined, entry.title ?? commandLabel(entry.command));
  }
  if (entry.state === 'error') return problem("This tile isn't working", 'alert-outline', entry.error);
  const offline = entry.state === 'offline';
  const node = entry.node_name || 'Its node';
  if (offline && !entry.data) return problem(`Not available: ${node} is offline`, 'cloud-off-outline');

  const data = entry.data as PackageTileData;
  const act: Act = { nodeId: entry.node_id, disabled: offline, testID, notify, refresh, risky: entry.risky, title: commandLabel(entry.command), large: size === 'large' };
  const asOf = parseServerDate(entry.as_of);
  return (
    <View testID={testID} style={[box, styles.gap]} accessibilityLabel={offline ? `${title}, offline` : title}>
      <Shape title={title} renamed={tile.title} data={data} onCountdownEnd={refresh} act={act} />
      {offline && (
        <View style={styles.offline}>
          <Icon source="cloud-off-outline" size={14} color={theme.colors.onSurfaceVariant} />
          <Text variant="labelSmall" numberOfLines={3} style={[muted, styles.flex]}>
            {asOf ? `As of ${formatTime(asOf)}, ` : ''}{node} is offline
          </Text>
        </View>
      )}
      {!!data.buttons?.length && (
        <Buttons buttons={data.buttons} act={act} testID={testID} />
      )}
    </View>
  );
};

/** Where a tile's buttons run: the node its data came from; off while that node is offline. */
interface Act {
  nodeId?: string;
  disabled: boolean;
  testID: string;
  notify: (msg: string) => void;
  refresh: () => void;
  /** The command is risky: a tap asks first (P1). */
  risky?: boolean;
  /** The command's name, for that question ("Shopping list asks before it acts"). */
  title: string;
  /** The tile is large: a chart gets more height. */
  large?: boolean;
}

const Shape: React.FC<{ title: string; renamed?: string; data: PackageTileData; onCountdownEnd: () => void; act: Act }> = ({ title, renamed, data, onCountdownEnd, act }) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  if (data.notice) {
    return (
      <View>
        <Text variant="labelMedium" numberOfLines={1} style={muted}>{title}</Text>
        <Text variant="bodyMedium">{data.notice}</Text>
      </View>
    );
  }
  if (!SHAPES.has(data.shape) || (data.shape === 'chart' && !isChartData(data))) {
    return (
      <View>
        <Text variant="labelMedium" numberOfLines={1} style={muted}>{title}</Text>
        <Text variant="bodyMedium">Update the app to see this tile.</Text>
      </View>
    );
  }
  if (data.shape === 'chart' && isChartData(data)) {
    return (
      <View style={styles.chart}>
        <Text variant="titleSmall" numberOfLines={1}>{title}</Text>
        <ChartView data={data} height={act.large ? 240 : 170} label={chartSummary(title, data)} testID={`${act.testID}-chart`} />
      </View>
    );
  }
  if (data.shape === 'list') return <ListShape title={title} data={data} act={act} />;
  if (data.shape === 'status') {
    return (
      <>
        <Icon source={data.icon || 'puzzle-outline'} size={24} color={theme.colors.onSurfaceVariant} />
        <View>
          <Text variant="titleSmall" numberOfLines={1}>{data.title || title}</Text>
          <Text variant="bodySmall" numberOfLines={1} style={muted}>
            {data.status}
            {!!data.ends_at && <Countdown endsAt={data.ends_at} onEnd={onCountdownEnd} />}
          </Text>
          {typeof data.progress === 'number' && (
            <ProgressBar progress={Math.min(1, Math.max(0, data.progress))} style={styles.progress} accessibilityLabel={data.title || title} />
          )}
        </View>
      </>
    );
  }
  return (
    <>
      <Icon source={data.icon || 'puzzle-outline'} size={24} color={theme.colors.onSurfaceVariant} />
      <View>
        {/* A value has no title of its own; the board's name for the tile (Q22) goes above it. */}
        {!!renamed && <Text variant="bodySmall" numberOfLines={1} style={muted}>{renamed}</Text>}
        <Text variant="headlineSmall" numberOfLines={1}>{data.value}</Text>
        <Text variant="bodySmall" numberOfLines={1} style={muted}>{data.label}</Text>
        {!!data.detail && <Text variant="labelSmall" numberOfLines={1} style={muted}>{data.detail}</Text>}
      </View>
    </>
  );
};

/**
 * A list tile's rows, each with up to two buttons of its own (B3). A row whose button worked is
 * hidden at once ("Bought" takes milk off the list) until the tile's next data arrives.
 */
const ListShape: React.FC<{ title: string; data: PackageTileData; act: Act }> = ({ title, data, act }) => {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  // Kept with the data it hid rows of: new data shows every row it has.
  const [hidden, setHidden] = useState<{ of: PackageTileData; titles: ReadonlySet<string> }>();
  const gone = hidden?.of === data ? hidden.titles : undefined;
  const hide = (t: string) => setHidden((h) => ({ of: data, titles: new Set(h?.of === data ? h.titles : []).add(t) }));
  const rows = (data.rows ?? []).filter((r) => !gone?.has(r.title));
  return (
    <View style={styles.list}>
      <Text variant="labelMedium" numberOfLines={1} style={muted}>{title}</Text>
      {rows.length === 0 ? (
        <Text variant="bodyMedium" style={muted}>{data.empty || 'Nothing here'}</Text>
      ) : (
        rows.map((r, i) => (
          <View key={`${i}-${r.title}`} style={styles.row}>
            {!!r.icon && <Icon source={r.icon} size={16} color={theme.colors.onSurfaceVariant} />}
            <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>{r.title}</Text>
            {!!r.subtitle && <Text variant="bodySmall" style={muted}>{r.subtitle}</Text>}
            {!!r.buttons?.length && (
              <Buttons buttons={r.buttons} act={act} testID={`${act.testID}-row-${i}`} about={r.title} onDone={() => hide(r.title)} />
            )}
          </View>
        ))
      )}
      {!!data.more && <Text variant="bodySmall" style={muted}>and {data.more} more</Text>}
    </View>
  );
};

/** Counts down to endsAt without asking the server, then asks once for the tile's new data. */
const Countdown: React.FC<{ endsAt: string; onEnd: () => void }> = ({ endsAt, onEnd }) => {
  const [now, setNow] = useState(() => Date.now());
  const text = countdownText(endsAt, now);
  useEffect(() => {
    if (text === null) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [text]);
  const ended = text === null;
  useEffect(() => {
    if (ended) onEnd();
    // Once per end time; onEnd is a fresh closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, endsAt]);
  return text ? <> · {text}</> : null;
};

/**
 * A tile's or a row's buttons (P1, B3): each runs its callback on the node the data came from, as
 * the viewer. A row's (about: its title) are text buttons named with the row ("Bought, Milk").
 */
const Buttons: React.FC<{
  buttons: InteractiveElement[];
  act: Act;
  testID: string;
  about?: string;
  onDone?: () => void;
}> = ({ buttons, act, testID, about, onDone }) => {
  const { nodeId, disabled, notify, refresh, risky, title } = act;
  const [pending, setPending] = useState<string | null>(null);
  const tap = async (b: InteractiveElement) => {
    if (!nodeId || pending) return;
    setPending(b.id);
    try {
      const job = await sendInteractiveCallback({
        command_name: b.command, callback_name: b.callback, data: b.data ?? {}, target_node_id: nodeId, navigation_type: 'stack',
      });
      const outcome = await awaitOutcome(job.id);
      if (outcome.failed) notify(outcome.message);
      else onDone?.();
    } catch (e) {
      notify(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setPending(null);
      // jarvisd marks the command's tiles due when the callback finishes; ask now, then once more
      // for the fetch that started.
      refresh();
      setTimeout(refresh, 2000);
    }
  };
  return (
    <View style={about ? styles.rowButtons : styles.buttons}>
      {buttons.slice(0, 2).map((b) => (
        <Button
          key={b.id}
          testID={`${testID}-button-${b.id}`}
          mode={about ? 'text' : 'contained-tonal'}
          compact
          disabled={disabled || !nodeId || (pending !== null && pending !== b.id)}
          loading={pending === b.id}
          accessibilityLabel={about ? `${b.label}, ${about}` : undefined}
          accessibilityHint={b.sublabel}
          onPress={() => {
            if (!risky) return void tap(b);
            Alert.alert(`${b.label}${about ? `: ${about}` : ''}?`, `${title} asks before it acts.`, [
              { text: 'Cancel', style: 'cancel' },
              { text: b.label, onPress: () => void tap(b) },
            ]);
          }}
        >
          {b.label}
        </Button>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  tile: { flex: 1, minHeight: 96, borderRadius: 16, padding: 12, justifyContent: 'space-between' },
  large: { minHeight: 200 },
  gap: { gap: 8 },
  start: { alignSelf: 'flex-start' },
  flex: { flex: 1 },
  list: { gap: 4 },
  chart: { gap: 4, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  offline: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  progress: { marginTop: 6, borderRadius: 3 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowButtons: { flexDirection: 'row', gap: 4 },
});

export default PackageTile;
