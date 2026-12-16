import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { FlatList, Modal, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, IconButton, SegmentedButtons, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CHART_RANGES, getTileData, type BoardTile, type ChartRange, type PackageTileData, type PackageTileEntry,
} from '../../api/boardsApi';
import { chartSummary, formatValue, isChartData, timeLabel, type ChartData } from '../../charts/chartOption';
import ChartView from './ChartView';

type DeviceChart = ChartData & Pick<PackageTileData, 'range' | 'collecting_since'>;

const rangeLong = (r?: ChartRange) => CHART_RANGES.find((x) => x.value === r)?.long ?? '';
const hasReadings = (d: ChartData) => d.series.some((s) => s.points.some((p) => p[1] !== null));

/** A device chart's name: its title on the board, else its sensors'. */
const chartTitle = (tile: BoardTile, data?: Pick<ChartData, 'series'>): string => {
  if (tile.title) return tile.title;
  const labels = data?.series.map((s) => s.label) ?? [];
  if (labels.length === 0) return 'Chart';
  return labels.length <= 2 ? labels.join(' and ') : `${labels[0]} and ${labels.length - 1} more`;
};

/** "Collecting since 9:40 PM" (or a date before today) when recording began inside the range. */
const collecting = (d: DeviceChart): string | null => {
  const since = d.collecting_since;
  const span = { '6h': 6, '24h': 24, '7d': 168, '30d': 720 }[d.range ?? '24h'] * 3_600_000;
  if (!since || since <= Date.now() - span) return null;
  const at = new Date(since);
  const today = at.toDateString() === new Date().toDateString();
  return `Collecting since ${today ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
};

interface Props {
  tile: BoardTile;
  entry: PackageTileEntry | undefined;
  householdId: string;
  boardId: string;
  index: number;
  testID: string;
}

/**
 * A device chart on a board (jarvis-server docs/CHART-TILES.md step 3): the sensors' recorded
 * readings over the tile's range, drawn by the same ChartView as package charts. Its expand
 * button opens the larger view, with range chips and the readings as a list.
 */
const DeviceChartTile: React.FC<Props> = ({ tile, entry, householdId, boardId, index, testID }) => {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const muted = { color: theme.colors.onSurfaceVariant };
  const box = [styles.tile, tile.size === 'large' && styles.large, { backgroundColor: theme.colors.elevation.level2 }];
  const data = entry?.data as DeviceChart | undefined;
  const chart = data && isChartData(data) ? data : undefined;
  const title = chartTitle(tile, chart);
  if (!entry) {
    return (
      <View testID={testID} style={box} accessible accessibilityLabel={`${title}: loading`}>
        <ActivityIndicator size={18} style={styles.start} />
      </View>
    );
  }
  if (!chart) {
    return (
      <View testID={testID} style={box} accessible accessibilityLabel={`${title}: needs a newer version of Jarvis`}>
        <Text variant="titleSmall" numberOfLines={1}>{title}</Text>
        <Text variant="bodySmall" style={muted}>Update Jarvis to see this chart.</Text>
      </View>
    );
  }
  const note = collecting(chart);
  return (
    <View testID={testID} style={[box, styles.gap]}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text variant="titleSmall" numberOfLines={1}>{title}</Text>
          <Text variant="labelSmall" style={muted}>{rangeLong(chart.range)}</Text>
        </View>
        <IconButton icon="arrow-expand" size={18} style={styles.expand} onPress={() => setOpen(true)}
          accessibilityLabel={`Open ${title}`} testID={`${testID}-open`} />
      </View>
      {hasReadings(chart) ? (
        <ChartView data={chart} height={tile.size === 'large' ? 240 : 170} testID={`${testID}-chart`}
          label={chartSummary(`${title}, ${rangeLong(chart.range).toLowerCase()}`, chart)} />
      ) : (
        <Text variant="bodySmall" style={muted}>Collecting readings. The first one arrives within 5 minutes.</Text>
      )}
      {!!note && hasReadings(chart) && <Text variant="labelSmall" style={muted}>{note}</Text>}
      {open && (
        <ChartModal title={title} first={chart} householdId={householdId} boardId={boardId} index={index}
          testID={`${testID}-view`} onClose={() => setOpen(false)} />
      )}
    </View>
  );
};

/** The larger view (C6): range chips that never change the saved board, and every reading (Q9). */
const ChartModal: React.FC<{
  title: string; first: DeviceChart; householdId: string; boardId: string; index: number; testID: string; onClose: () => void;
}> = ({ title, first, householdId, boardId, index, testID, onClose }) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<ChartRange>(first.range ?? '24h');
  const q = useQuery({
    queryKey: ['boards', householdId, boardId, 'chart', index, range],
    queryFn: () => getTileData(householdId, boardId, { index, range }),
    enabled: range !== first.range,
    retry: 0,
  });
  const fetched = q.data?.[0]?.data as DeviceChart | undefined;
  const data = range === first.range ? first : fetched && isChartData(fetched) ? fetched : undefined;
  const muted = { color: theme.colors.onSurfaceVariant };
  const note = data && collecting(data);
  const times = data && hasReadings(data) ? readingTimes(data) : [];
  const step = times.length > 1 ? times[0] - times[1] : 3_600_000;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View testID={testID} style={[styles.modal, { backgroundColor: theme.colors.background, paddingBottom: insets.bottom }]}>
        <Appbar.Header statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={onClose} accessibilityLabel="Close" testID={`${testID}-close`} />
          <Appbar.Content title={title} />
        </Appbar.Header>
        {/* A list, not a ScrollView: 30 days is 720 rows of readings. */}
        <FlatList
          data={times}
          keyExtractor={(t) => String(t)}
          renderItem={({ item }) => (data ? <Reading data={data} t={item} step={step} /> : null)}
          contentContainerStyle={styles.body}
          ListHeaderComponent={<View style={styles.header}>
          <SegmentedButtons value={range} onValueChange={(v) => setRange(v as ChartRange)}
            buttons={CHART_RANGES.map((r) => ({ value: r.value, label: r.label, accessibilityLabel: r.long, testID: `${testID}-range-${r.value}` }))} />
          {q.isError && range !== first.range ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.error }}>Couldn’t load this range. Close the chart and try again.</Text>
          ) : !data ? (
            <ActivityIndicator style={styles.loading} />
          ) : hasReadings(data) ? (
            <>
              <ChartView data={data} height={260} testID={`${testID}-chart`}
                label={chartSummary(`${title}, ${rangeLong(range).toLowerCase()}`, data)} />
              {!!note && <Text variant="labelSmall" style={muted}>{note}</Text>}
              <Text variant="titleSmall">Readings</Text>
            </>
          ) : (
            <Text variant="bodyMedium" style={muted}>Collecting readings. The first one arrives within 5 minutes.</Text>
          )}
          </View>}
        />
      </View>
    </Modal>
  );
};

/** Every reading time in the range, newest first. */
const readingTimes = (d: ChartData) => [...new Set(d.series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => b - a);

/** One reading time: a line per sensor. */
const Reading: React.FC<{ data: ChartData; t: number; step: number }> = ({ data, t, step }) => {
  const theme = useTheme();
  const unit = data.unit ? ` ${data.unit}` : '';
  const many = data.series.length > 1;
  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <View style={[styles.reading, { borderBottomColor: theme.colors.outlineVariant }]}>
      <Text variant="bodyMedium" style={styles.time}>{timeLabel(t, step)}</Text>
      <View style={styles.values}>
        {data.series.map((s) => {
          const v = s.points.find((p) => p[0] === t)?.[1];
          return (
            <Text key={s.label} variant="bodyMedium" style={v == null ? muted : undefined}>
              {many ? `${s.label}: ` : ''}{v == null ? 'No reading' : `${formatValue(v)}${unit}`}
            </Text>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  tile: { flex: 1, minHeight: 96, borderRadius: 16, padding: 12 },
  large: { minHeight: 200 },
  gap: { gap: 6 },
  start: { alignSelf: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  flex: { flex: 1 },
  expand: { margin: -8 },
  modal: { flex: 1 },
  body: { padding: 16 },
  header: { gap: 16, marginBottom: 4 },
  loading: { marginVertical: 80 },
  reading: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  time: { width: 110 },
  values: { flex: 1, alignItems: 'flex-end', gap: 2 },
});

export default DeviceChartTile;
