import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { useMutation, useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Icon, Text, useTheme } from 'react-native-paper';

import { getNode, NodeInfo, nodeErrorMessage, sendProblemReport } from '../../api/nodeApi';
import { NodesStackParamList } from '../../navigation/types';
import { parseServerDate } from '../../utils/serverTime';

const POLL_MS = 15_000;

/** How the steps name a speaker: "the Kitchen speaker". */
const speakerName = (n: Pick<NodeInfo, 'room'>) => `the ${n.room?.replace(/[_-]+/g, ' ').trim() || 'Jarvis'} speaker`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** When the speaker last answered: the time today, else the day and time. */
const offlineSince = (iso: string | null, now: Date = new Date()): string => {
  const t = parseServerDate(iso);
  if (!t) return '';
  const today = t.toDateString() === now.toDateString();
  return t.toLocaleString(
    undefined,
    today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  );
};

/** "Sam", "Sam and Alex", "Sam, Alex and Jo". */
const names = (list: string[]) =>
  list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;

/**
 * NodeFixScreen is Help me fix it (jarvis-server SIMPLE-SETUP N8, the PhoneFix mockup): a few
 * plain checks for an offline speaker, ending in a report to whoever set up Jarvis (the
 * household's admins). It watches the speaker and says so when it comes back.
 */
const NodeFixScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation();
  const { nodeId } = useRoute<RouteProp<NodesStackParamList, 'NodeFix'>>().params;
  const [light, setLight] = useState<boolean | null>(null);
  const node = useQuery({
    queryKey: ['node-fix', nodeId],
    queryFn: () => getNode(nodeId),
    refetchInterval: POLL_MS,
    retry: false,
  });
  const report = useMutation({ mutationFn: () => sendProblemReport(nodeId, light) });

  const n = node.data;
  const name = n ? speakerName(n) : '';
  const muted = { color: theme.colors.onSurfaceVariant };
  const step = [styles.step, { borderColor: theme.colors.outlineVariant }];

  const body = () => {
    if (node.isError) {
      return (
        <View style={styles.center}>
          <Text variant="bodyMedium">{nodeErrorMessage(node.error, "Couldn't load this speaker.")}</Text>
          <Button onPress={() => node.refetch()}>Try again</Button>
        </View>
      );
    }
    if (!n) return <ActivityIndicator style={styles.center} />;
    if (n.online) {
      return (
        <>
          <Text variant="headlineSmall" style={styles.title}>{`${capital(name)} is back online`}</Text>
          <View style={[styles.step, styles.row, { borderColor: theme.colors.outlineVariant }]}>
            <Icon source="check-circle" size={20} color="#1d7339" />
            <Text variant="bodyLarge" style={styles.flex}>{`${capital(name)} is talking to Jarvis again.`}</Text>
          </View>
        </>
      );
    }
    const since = offlineSince(n.last_seen);
    return (
      <>
        <Text variant="headlineSmall" style={styles.title}>{`${capital(name)} is offline`}</Text>
        <Text variant="bodyLarge" style={muted}>
          {`It stopped answering${since ? ` at ${since}` : ''}. Let's check a few things.`}
        </Text>
        <View style={[step, styles.row]}>
          <Icon source="check" size={20} color="#1d7339" />
          <Text variant="bodyLarge" style={styles.flex}>Your Jarvis computer is on and working</Text>
        </View>
        <View style={[styles.step, styles.current, { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryContainer }]}>
          <Text variant="bodyLarge" style={styles.strong}>Is the speaker's light on?</Text>
          <View style={styles.row}>
            <Button testID="node-fix-light-yes" mode={light === true ? 'contained' : 'outlined'} onPress={() => setLight(true)}>
              Yes
            </Button>
            <Button testID="node-fix-light-no" mode={light === false ? 'contained' : 'outlined'} onPress={() => setLight(false)}>
              No, it's dark
            </Button>
          </View>
        </View>
        {light !== null && (
          <View style={step}>
            <Text testID="node-fix-next" variant="bodyLarge" style={muted}>
              {light
                ? "Then unplug it for 10 seconds and plug it back in. It takes a minute to start; this screen will say when it's back."
                : "Check that it's plugged in and the outlet works: plug a lamp into the same outlet, or move the speaker to another one."}
            </Text>
          </View>
        )}
        <View style={styles.report}>
          <Text variant="bodyLarge" style={muted}>Still stuck?</Text>
          {report.isSuccess ? (
            <View style={styles.row}>
              <Icon source="check-circle" size={20} color="#1d7339" />
              <Text testID="node-fix-sent" variant="bodyLarge" style={styles.flex}>{`Sent to ${names(report.data)}.`}</Text>
            </View>
          ) : (
            <>
              <Button
                testID="node-fix-report"
                mode="contained"
                onPress={() => report.mutate()}
                loading={report.isPending}
                disabled={report.isPending}
              >
                Send a report to whoever set up Jarvis
              </Button>
              {report.isError && (
                <HelperText type="error" visible testID="node-fix-error">
                  {nodeErrorMessage(report.error, "The report couldn't be sent. Try again in a minute.")}
                </HelperText>
              )}
            </>
          )}
        </View>
      </>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction testID="node-fix-back" onPress={() => navigation.goBack()} />
        <Appbar.Content title={n ? capital(name) : 'Help me fix it'} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content}>{body()}</ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, paddingBottom: 32, gap: 14 },
  center: { marginTop: 32, alignItems: 'center', gap: 8 },
  title: { fontWeight: '700' },
  step: { padding: 14, borderWidth: 1, borderRadius: 14 },
  current: { borderWidth: 2, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  flex: { flex: 1 },
  strong: { fontWeight: '600' },
  report: { marginTop: 12, gap: 8 },
});

export default NodeFixScreen;
