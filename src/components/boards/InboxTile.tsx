import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Badge, Icon, Text, useTheme } from 'react-native-paper';

import type { BoardTile, PackageTileEntry } from '../../api/boardsApi';
import type { RootStackParamList } from '../../navigation/types';
import { inboxRouteForCategory } from '../../utils/inboxRoute';
import { formatLastSeen } from '../../utils/serverTime';

interface Props {
  tile: BoardTile;
  entry: PackageTileEntry | undefined;
  testID: string;
}

/**
 * An inbox tile (jarvis-server docs/BOARDS.md Q23, Q24): the viewer's own unread items, newest
 * first, each opening the item; "high" priority shows only the urgent ones. Each member sees their
 * own, so a Household board shows everyone a different list.
 */
const InboxTile: React.FC<Props> = ({ tile, entry, testID }) => {
  const theme = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const high = tile.priority === 'high';
  const title = tile.title || (high ? 'Alerts' : 'Inbox');
  const muted = { color: theme.colors.onSurfaceVariant };
  const box = [styles.tile, tile.size === 'large' && styles.large, { backgroundColor: theme.colors.elevation.level2 }];
  if (!entry || entry.state === 'loading') {
    return (
      <View testID={testID} style={box} accessible accessibilityLabel={`${title}: loading`}>
        <ActivityIndicator size={18} style={styles.start} />
      </View>
    );
  }
  if (entry.state !== 'ready' || !entry.data) {
    return (
      <View testID={testID} style={[box, styles.gap]} accessible accessibilityLabel={`${title}: not available`}>
        <Text variant="titleSmall" numberOfLines={1}>{title}</Text>
        <Text variant="bodySmall" style={muted}>{entry.error || "This tile isn't working"}</Text>
      </View>
    );
  }
  const items = entry.data.items ?? [];
  const total = entry.data.total ?? items.length;
  const more = total - items.length;
  const openList = () => navigation.navigate('Inbox', { screen: 'InboxList' } as never);
  return (
    <View testID={testID} style={[box, styles.gap]}>
      <Pressable onPress={openList} style={styles.head} accessibilityRole="button"
        accessibilityLabel={`${title}, ${total} unread`} testID={`${testID}-open`}>
        <Icon source={high ? 'bell-ring-outline' : 'inbox-outline'} size={16} color={theme.colors.onSurfaceVariant} />
        <Text variant="labelLarge" style={[styles.flex, muted]} numberOfLines={1}>{title}</Text>
        {total > 0 && <Badge size={20}>{total > 99 ? '99+' : total}</Badge>}
      </Pressable>
      {items.length === 0 ? (
        <Text variant="bodyMedium" style={muted}>{high ? 'No alerts' : 'Nothing unread'}</Text>
      ) : (
        items.map((it, i) => (
          <Pressable key={it.id} testID={`${testID}-item-${i}`} accessibilityRole="button"
            accessibilityLabel={`${it.high && !high ? 'High priority: ' : ''}${it.title}, ${formatLastSeen(it.created_at, true)}`}
            onPress={() => navigation.navigate('Inbox', { screen: inboxRouteForCategory(it.category), params: { itemId: it.id } } as never)}
            style={[styles.row, i > 0 && { borderTopColor: theme.colors.outlineVariant, borderTopWidth: StyleSheet.hairlineWidth }]}>
            {it.high && !high && <Icon source="bell-ring-outline" size={14} color={theme.colors.error} />}
            <Text variant="bodyMedium" style={styles.flex} numberOfLines={1}>{it.title}</Text>
            <Text variant="labelSmall" style={muted}>{formatLastSeen(it.created_at, true)}</Text>
          </Pressable>
        ))
      )}
      {more > 0 && (
        <Pressable onPress={openList} accessibilityRole="button" testID={`${testID}-more`} style={styles.more}>
          <Text variant="labelMedium" style={muted}>and {more} more</Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  tile: { flex: 1, minHeight: 96, borderRadius: 16, padding: 12 },
  large: { minHeight: 200 },
  gap: { gap: 2 },
  start: { alignSelf: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  more: { minHeight: 32, justifyContent: 'center' },
});

export default InboxTile;
