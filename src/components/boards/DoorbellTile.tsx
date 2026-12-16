import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text, useTheme } from 'react-native-paper';

import type { BoardTile, PackageTileEntry } from '../../api/boardsApi';
import type { RootStackParamList } from '../../navigation/types';
import { downloadInboxMedia } from '../../services/inboxMediaService';
import { formatLastSeen } from '../../utils/serverTime';

interface Props {
  tile: BoardTile;
  entry: PackageTileEntry | undefined;
  /** The tile's name: its rename, or the camera's. */
  name: string;
  testID: string;
}

/** The card's picture, downloaded with the user's token to the inbox media cache. */
const useSnapshot = (itemId?: string, snapshotId?: string) => {
  const key = itemId && snapshotId ? `${itemId}/${snapshotId}` : '';
  // Kept with the card it belongs to, so a newer card shows loading until its own picture arrives.
  const [got, setGot] = useState<{ key: string; uri: string | null }>({ key: '', uri: null });
  useEffect(() => {
    if (!itemId || !snapshotId) return;
    const k = `${itemId}/${snapshotId}`;
    let live = true;
    downloadInboxMedia(`/api/v0/inbox/${encodeURIComponent(itemId)}/attachments/${encodeURIComponent(snapshotId)}`, 'image/jpeg').then(
      (uri) => live && setGot({ key: k, uri }),
      () => live && setGot({ key: k, uri: null }),
    );
    return () => {
      live = false;
    };
  }, [itemId, snapshotId]);
  const mine = got.key === key && key !== '';
  return { uri: mine ? got.uri : null, failed: mine && got.uri === null };
};

/**
 * A doorbell tile (jarvis-server docs/BOARDS.md Q25): one camera's last ring or visitor, with the
 * card's picture, its time and, when a member or guest was recognised, their name. Tapping opens
 * the card.
 */
const DoorbellTile: React.FC<Props> = ({ tile, entry, name, testID }) => {
  const theme = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const ev = entry?.state === 'ready' ? entry.data?.event ?? undefined : undefined;
  const { uri, failed } = useSnapshot(ev?.id, ev?.snapshot_id);
  const large = tile.size === 'large';
  const muted = { color: theme.colors.onSurfaceVariant };
  const box = [styles.tile, large && styles.large, { backgroundColor: theme.colors.elevation.level2 }];

  if (!entry || entry.state === 'loading') {
    return (
      <View testID={testID} style={box} accessible accessibilityLabel={`${name}: loading`}>
        <ActivityIndicator size={18} style={styles.start} />
      </View>
    );
  }
  if (entry.state !== 'ready' || !entry.data || !ev) {
    const why = entry.state !== 'ready' || !entry.data ? entry.error || "This tile isn't working" : 'No rings or visitors yet';
    return (
      <View testID={testID} style={[box, styles.gap]} accessible accessibilityLabel={`${name}: ${why}`}>
        <Icon source="bell-ring-outline" size={20} color={theme.colors.onSurfaceVariant} />
        <Text variant="titleSmall" numberOfLines={1} style={styles.push}>{name}</Text>
        <Text variant="bodySmall" style={muted}>{why}</Text>
      </View>
    );
  }

  const when = formatLastSeen(ev.created_at, true);
  return (
    <Pressable testID={testID} accessibilityRole="button"
      accessibilityLabel={`${name}: ${ev.title}${ev.name ? `, ${ev.name}` : ''}, ${when}`}
      onPress={() => navigation.navigate('Inbox', { screen: 'InboxDetail', params: { itemId: ev.id } } as never)}
      style={[box, large ? styles.column : styles.row]}>
      {ev.snapshot_id ? (
        <View style={[styles.picture, large ? styles.pictureLarge : styles.pictureWide, { backgroundColor: theme.colors.surfaceVariant }]}>
          {uri ? <Image testID={`${testID}-snapshot`} source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            : failed ? <Icon source="image-off-outline" size={18} color={theme.colors.onSurfaceVariant} />
            : null}
        </View>
      ) : null}
      <View style={styles.text}>
        <View style={styles.head}>
          <Icon source="bell-ring-outline" size={14} color={theme.colors.onSurfaceVariant} />
          <Text variant="labelMedium" style={[styles.flex, muted]} numberOfLines={1}>{name}</Text>
        </View>
        <Text variant="bodyMedium" numberOfLines={large ? 2 : 1}>{ev.title}</Text>
        <Text variant="labelSmall" style={muted} numberOfLines={1}>
          {ev.name ? <Text variant="labelSmall">{ev.name} · </Text> : null}{when}
        </Text>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  tile: { flex: 1, minHeight: 96, borderRadius: 16, padding: 12 },
  large: { minHeight: 200 },
  gap: { gap: 2 },
  start: { alignSelf: 'flex-start' },
  push: { marginTop: 'auto' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  column: { gap: 8 },
  picture: { borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  pictureWide: { height: 72, aspectRatio: 16 / 9 },
  pictureLarge: { width: '100%', aspectRatio: 16 / 9 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
});

export default DoorbellTile;
