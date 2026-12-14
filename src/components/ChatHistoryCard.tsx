import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, HelperText, Text } from 'react-native-paper';

import { clearThread, getThread, setThreadRetention } from '../api/threadApi';

const DAYS = [7, 30, 90, 180, 365];
const daysLabel = (d: number) => (d === 365 ? '1 year' : `${d} days`);

/**
 * The member's chat history (server ALWAYS-ON.md G3, decision 4): how long it is kept (90 days by
 * default, for every household) and clearing it in this household. Only they can read it.
 */
const ChatHistoryCard = ({ householdId }: { householdId: string }) => {
  const [days, setDays] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    let live = true;
    setDays(null);
    getThread(householdId, undefined, 1)
      .then((p) => live && setDays(p.retention_days))
      .catch(() => live && setError("Couldn't load your chat history settings."));
    return () => {
      live = false;
    };
  }, [householdId]);

  const keep = useCallback(
    async (d: number) => {
      setError(null);
      setSaving(true);
      try {
        setDays(await setThreadRetention(householdId, d));
      } catch {
        setError("Couldn't change it. Try again.");
      } finally {
        setSaving(false);
      }
    },
    [householdId],
  );

  const confirmClear = () =>
    Alert.alert(
      'Clear your chat history?',
      "Every message in this household's chat history is deleted. Jarvis won't remember earlier turns, and the cards stay in your inbox.",
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Clear history',
          style: 'destructive',
          onPress: async () => {
            setError(null);
            setClearing(true);
            try {
              await clearThread(householdId);
            } catch {
              setError("Couldn't clear it. Try again.");
            } finally {
              setClearing(false);
            }
          },
        },
      ],
    );

  // A value set some other way (the web, the API) is still shown as the current choice.
  const choices = [...new Set([...DAYS, ...(days ? [days] : [])])].sort((a, b) => a - b);

  return (
    <Card style={styles.card} testID="settings-section-chat-history">
      <Card.Content>
        <Text variant="titleMedium" style={styles.title}>
          Chat history
        </Text>
        <Text variant="bodySmall" style={styles.hint}>
          Your chats with Jarvis, what you said to a node that knew your voice, and Jarvis’s messages to you. Only you can see it.
        </Text>
        <Text variant="bodyMedium" style={styles.label}>
          Keep for
        </Text>
        <View style={styles.chips}>
          {choices.map((d) => (
            <Chip
              key={d}
              compact
              selected={days === d}
              showSelectedCheck={false}
              mode={days === d ? 'flat' : 'outlined'}
              disabled={days === null || saving}
              onPress={() => days !== d && keep(d)}
              testID={`chat-history-keep-${d}`}
              accessibilityState={{ selected: days === d }}
            >
              {daysLabel(d)}
            </Chip>
          ))}
        </View>
        {!!error && (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        )}
        <Button
          mode="outlined"
          icon="delete-outline"
          style={styles.clear}
          loading={clearing}
          disabled={clearing}
          onPress={confirmClear}
          testID="chat-history-clear"
        >
          Clear history
        </Button>
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: 16 },
  title: { fontWeight: '600', marginBottom: 8 },
  hint: { opacity: 0.7 },
  label: { marginTop: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  clear: { alignSelf: 'flex-start', marginTop: 12 },
});

export default ChatHistoryCard;
