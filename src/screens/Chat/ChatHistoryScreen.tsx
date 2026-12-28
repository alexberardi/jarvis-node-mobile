import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useInfiniteQuery } from '@tanstack/react-query';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { ConversationSummary, listConversations } from '../../api/conversationsApi';
import { useAuth } from '../../auth/AuthContext';
import type { RootStackParamList } from '../../navigation/types';
import { pageTitleStyle } from '../../theme';
import { parseServerDate } from '../../utils/serverTime';

export const when = (iso: string) =>
  parseServerDate(iso)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

/** The member's past chat conversations, newest first: each its first line and date. */
const ChatHistoryScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const hh = useAuth().state.activeHouseholdId;

  const q = useInfiniteQuery({
    queryKey: ['conversations', hh],
    queryFn: ({ pageParam }) => listConversations(hh!, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: !!hh,
  });
  const rows = q.data?.pages.flatMap((p) => p.conversations) ?? [];

  const row = ({ item }: { item: ConversationSummary }) => (
    <TouchableRipple
      testID={`conversation-${item.id}`}
      onPress={() => navigation.navigate('Conversation', { id: item.id, nodeId: item.node_id })}
      style={[styles.row, { borderBottomColor: theme.colors.outlineVariant }]}
    >
      <View>
        <Text variant="bodyLarge" numberOfLines={1}>
          {item.first_user_text || 'Conversation'}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {when(item.last_at)}
        </Text>
      </View>
    </TouchableRipple>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="History" titleStyle={pageTitleStyle(theme)} />
      </Appbar.Header>
      {q.isLoading ? (
        <ActivityIndicator style={styles.center} />
      ) : q.isError ? (
        <View style={styles.center}>
          <Text variant="bodyLarge" style={{ color: theme.colors.error, marginBottom: 12 }}>
            Couldn't load your conversations.
          </Text>
          <Button mode="outlined" onPress={() => q.refetch()}>
            Retry
          </Button>
        </View>
      ) : (
        <FlatList
          testID="history-list"
          data={rows}
          keyExtractor={(c) => c.id}
          renderItem={row}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator style={styles.footer} /> : null}
          ListEmptyComponent={
            <Text variant="bodyLarge" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
              No past conversations yet.
            </Text>
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignSelf: 'center', alignItems: 'center', paddingHorizontal: 32, paddingTop: 48, textAlign: 'center' },
  row: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  footer: { marginVertical: 16 },
});

export default ChatHistoryScreen;
