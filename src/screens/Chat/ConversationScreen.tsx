import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, useTheme } from 'react-native-paper';

import { getConversation, toChatMessage } from '../../api/conversationsApi';
import { useAuth } from '../../auth/AuthContext';
import ChatBubble from '../../components/ChatBubble';
import { openChatContinuing } from '../../navigation/deepLinks';
import type { RootStackParamList } from '../../navigation/types';
import { pageTitleStyle } from '../../theme';

/** One past conversation, read-only; Continue (while it is still open) carries on in the chat. */
const ConversationScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { id, nodeId } = useRoute<RouteProp<RootStackParamList, 'Conversation'>>().params;
  const hh = useAuth().state.activeHouseholdId;

  const q = useQuery({
    queryKey: ['conversation', hh, id],
    queryFn: () => getConversation(hh!, id),
    enabled: !!hh,
  });
  const messages = (q.data?.messages ?? []).map(toChatMessage);

  const carryOn = () => {
    openChatContinuing({ id, nodeId: nodeId ?? null, messages, toolsChanged: q.data?.tools_changed });
    navigation.navigate('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } } as never);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Conversation" titleStyle={pageTitleStyle(theme)} />
      </Appbar.Header>
      {q.isLoading ? (
        <ActivityIndicator style={styles.center} />
      ) : q.isError ? (
        <View style={styles.center}>
          <Text variant="bodyLarge" style={{ color: theme.colors.error, marginBottom: 12 }}>
            Couldn't load this conversation.
          </Text>
          <Button mode="outlined" onPress={() => q.refetch()}>
            Retry
          </Button>
        </View>
      ) : (
        <>
          <FlatList
            testID="conversation-messages"
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={({ item }) => <ChatBubble message={item} />}
            contentContainerStyle={styles.list}
          />
          {q.data?.open && (
            <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
              <Button mode="contained" icon="chat-outline" onPress={carryOn} testID="conversation-continue">
                Continue
              </Button>
            </View>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 48 },
  list: { paddingHorizontal: 12, paddingVertical: 8 },
  footer: { padding: 12, borderTopWidth: StyleSheet.hairlineWidth },
});

export default ConversationScreen;
