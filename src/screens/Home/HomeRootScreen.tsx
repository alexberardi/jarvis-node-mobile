import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { useHomePreference } from '../../hooks/useHomePreference';
import { pendingIntentSeq, subscribePendingIntent } from '../../navigation/deepLinks';
import BoardsScreen from './BoardsScreen';
import HomeScreen from './HomeScreen';

/**
 * The Home tab (BOARDS.md Q1): chat or boards, by this device's preference (Q9). On Boards the
 * robot icon shows the chat. The chat stays mounted underneath so it keeps its conversation and
 * warm-up, exactly as when it was the whole tab.
 */
const HomeRootScreen = () => {
  const pref = useHomePreference();
  const [chatOpen, setChatOpen] = useState(false);
  const boards = pref === 'boards';
  const showChat = !boards || chatOpen;

  // A quick-open link (://chat, ://stt) always means the chat, even when Home opens to Boards.
  // The chat itself consumes the intent; this only uncovers it.
  const seenSeq = useRef(0);
  const showChatForLink = useCallback(() => {
    if (pendingIntentSeq() !== seenSeq.current) {
      seenSeq.current = pendingIntentSeq();
      setChatOpen(true);
    }
  }, []);
  useEffect(() => subscribePendingIntent(showChatForLink), [showChatForLink]);
  useFocusEffect(showChatForLink);

  // Android back from a chat opened on Boards returns to Boards.
  useFocusEffect(
    useCallback(() => {
      if (!boards || !chatOpen) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setChatOpen(false);
        return true;
      });
      return () => sub.remove();
    }, [boards, chatOpen]),
  );

  if (pref === null) return <View style={styles.fill} />;
  return (
    <View style={styles.fill}>
      <View style={[styles.fill, !showChat && styles.hidden]} pointerEvents={showChat ? 'auto' : 'none'}>
        <HomeScreen onBack={boards ? () => setChatOpen(false) : undefined} />
      </View>
      {boards && (
        <View style={[StyleSheet.absoluteFill, showChat && styles.hidden]} pointerEvents={showChat ? 'none' : 'auto'}>
          <BoardsScreen visible={!showChat} onOpenChat={() => setChatOpen(true)} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
});

export default HomeRootScreen;
