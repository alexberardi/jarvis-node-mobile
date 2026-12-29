import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Icon,
  IconButton,
  Text,
  useTheme,
} from 'react-native-paper';

import { apiErrorMessage, isPantryDisabledError } from '../../api/householdSettingsApi';
import { pollCCInstallStatus, pollInstallStatus, requestInstall } from '../../api/packageInstallApi';
import { pollTestInstallStatus } from '../../api/testInstallApi';
import { useToolsVersion } from '../../contexts/ToolsContext';
import { usePantryGate } from '../../components/PantryGate';
import { StoreStackParamList, type RootStackParamList } from '../../navigation/types';
import type { InstallStatus, InstallStatusValue } from '../../types/Package';
import { installStatusLabel, isTerminalInstallStatus } from '../../utils/packageStatus';
import { safeJsonParse } from '../../utils/safeJson';
import SendToForgeCard from './SendToForgeCard';

type Nav = NativeStackNavigationProp<StoreStackParamList & RootStackParamList>;
type Route = RouteProp<StoreStackParamList, 'InstallProgress'>;

interface InstallEntry {
  requestId: string;
  nodeId: string;
  nodeName: string;
}

const POLL_INTERVAL_MS = 750;
const MAX_CONSECUTIVE_FAILURES = 5;

const InstallProgressScreen = () => {
  const navigation = useNavigation<Nav>();
  const { markDisabled } = usePantryGate();
  const route = useRoute<Route>();
  const theme = useTheme();
  const { invalidateTools } = useToolsVersion();

  const { packageName, commandName, githubRepoUrl, gitTag, mode } = route.params;
  const isTestInstall = mode === 'test';
  const isCCProvider = mode === 'cc-provider';

  const parsedInstalls = safeJsonParse<any[]>(route.params.installs, []);
  const initialInstalls: InstallEntry[] = isCCProvider
    ? parsedInstalls.length > 0
      ? [{ requestId: parsedInstalls[0], nodeId: 'cc', nodeName: 'Command Center' }]
      : []
    : parsedInstalls;

  const [installs, setInstalls] = useState<InstallEntry[]>(initialInstalls);
  const [statuses, setStatuses] = useState<Map<string, InstallStatus>>(new Map());
  const [pollError, setPollError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<Set<string>>(new Set());
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const consecutiveFailuresRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const pollAll = useCallback(async () => {
    try {
      const updates = await Promise.allSettled(
        installs.map(async (entry) => {
          const status = isCCProvider
            ? await pollCCInstallStatus(entry.requestId)
            : isTestInstall
              ? await pollTestInstallStatus(entry.nodeId, entry.requestId)
              : await pollInstallStatus(entry.nodeId, entry.requestId);
          return { key: entry.requestId, status };
        }),
      );

      const allRejected = updates.every((r) => r.status === 'rejected');
      if (allRejected) {
        consecutiveFailuresRef.current += 1;
        if (consecutiveFailuresRef.current >= MAX_CONSECUTIVE_FAILURES) {
          console.error('[InstallProgressScreen] Polling stopped after 5 consecutive failures');
          setPollError('Unable to reach the server. Check your connection and try again.');
          stopPolling();
          return;
        }
      } else {
        consecutiveFailuresRef.current = 0;
        setPollError(null);
      }

      setStatuses((prev) => {
        const next = new Map(prev);
        for (const result of updates) {
          if (result.status === 'fulfilled') {
            next.set(result.value.key, result.value.status);
          }
        }
        return next;
      });
    } catch (error) {
      consecutiveFailuresRef.current += 1;
      console.error('[InstallProgressScreen] Poll error', error);
      if (consecutiveFailuresRef.current >= MAX_CONSECUTIVE_FAILURES) {
        setPollError('Unable to reach the server. Check your connection and try again.');
        stopPolling();
      }
    }
  }, [installs, stopPolling]);

  useEffect(() => {
    // Initial poll
    pollAll();

    intervalRef.current = setInterval(pollAll, POLL_INTERVAL_MS);

    return () => {
      stopPolling();
    };
  }, [pollAll, stopPolling]);

  // Stop polling when all are terminal
  useEffect(() => {
    if (statuses.size === 0) return;
    const allTerminal = installs.every((entry) => {
      const s = statuses.get(entry.requestId);
      return s && isTerminalInstallStatus(s.status);
    });
    if (allTerminal) {
      stopPolling();
      // Signal that tools changed so useChat re-warms on next use.
      invalidateTools();
    }
  }, [statuses, installs, stopPolling]);

  const handleCheckStatus = async () => {
    consecutiveFailuresRef.current = 0;
    setPollError(null);
    await pollAll();
  };

  const handleRetry = async (entry: InstallEntry) => {
    setRetrying((prev) => new Set(prev).add(entry.nodeId));
    try {
      const result = await requestInstall(entry.nodeId, commandName, githubRepoUrl, gitTag);
      const newEntry: InstallEntry = { ...entry, requestId: result.id };

      setInstalls((prev) => prev.map((e) => (e.nodeId === entry.nodeId ? newEntry : e)));
      setStatuses((prev) => {
        const next = new Map(prev);
        next.delete(entry.requestId);
        return next;
      });

      // Resume polling if it was stopped
      if (!intervalRef.current) {
        consecutiveFailuresRef.current = 0;
        setPollError(null);
        intervalRef.current = setInterval(pollAll, POLL_INTERVAL_MS);
      }
    } catch (e: unknown) {
      if (isPantryDisabledError(e)) {
        markDisabled();
        return;
      }
      const msg = apiErrorMessage(e, 'Retry failed');
      setStatuses((prev) => {
        const next = new Map(prev);
        next.set(entry.requestId, {
          ...prev.get(entry.requestId)!,
          status: 'failed',
          error_message: msg,
        });
        return next;
      });
    } finally {
      setRetrying((prev) => {
        const next = new Set(prev);
        next.delete(entry.nodeId);
        return next;
      });
    }
  };

  const allDone = installs.every((entry) => {
    const s = statuses.get(entry.requestId);
    return s && isTerminalInstallStatus(s.status);
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <IconButton
          icon="arrow-left"
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          testID="install-progress-back-button"
        />
        <Text
          variant="headlineSmall"
          style={[styles.title, { color: theme.colors.onBackground }]}
        >
          {isTestInstall ? 'Testing' : 'Installing'} {packageName || commandName}
        </Text>
      </View>

      {pollError && (
        <View style={styles.errorBanner}>
          <Icon source="alert-circle" size={20} color={theme.colors.error} />
          <Text variant="bodyMedium" style={[styles.errorText, { color: theme.colors.error }]}>
            {pollError}
          </Text>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.scroll}>
        {route.params.needsSetup && !isTestInstall && installs.some((e) => statuses.get(e.requestId)?.status === 'completed') && (
          <Card style={[styles.card, { backgroundColor: theme.dark ? '#431407' : '#fff7ed' }]} testID="install-next-setup">
            <Card.Content style={{ gap: 8 }}>
              <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.dark ? '#fed7aa' : '#9a3412' }}>
                Next: set it up
              </Text>
              <Text variant="bodyMedium">
                {packageName || commandName} needs an account or a key before it can work.
              </Text>
              <Button
                mode="contained"
                icon="key-chain-variant"
                style={{ alignSelf: 'flex-start' }}
                testID="install-open-credentials"
                onPress={() => {
                  // The add-on's Secrets page on the first computer it installed on (SETUP-PARITY item 8).
                  const done = installs.find((e) => statuses.get(e.requestId)?.status === 'completed');
                  if (done) navigation.navigate('AddonSetup', { nodeId: done.nodeId, pkg: commandName });
                }}
              >
                Set it up
              </Button>
            </Card.Content>
          </Card>
        )}
        {installs.map((entry) => {
          const status = statuses.get(entry.requestId);
          const statusValue: InstallStatusValue = status?.status || 'pending';

          return (
            <Card key={entry.requestId} style={styles.card} testID={`install-progress-card-${entry.requestId}`}>
              <Card.Content style={styles.cardContent}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium">{entry.nodeName}</Text>
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant }}
                    testID={`install-progress-status-label-${entry.requestId}`}
                  >
                    {installStatusLabel(statusValue, !!pollError, status?.error_message)}
                  </Text>
                </View>

                <View style={styles.statusIcon}>
                  {(statusValue === 'pending' || statusValue === 'restarting') && !pollError && (
                    <ActivityIndicator size={24} />
                  )}
                  {(statusValue === 'pending' || statusValue === 'restarting') && pollError && (
                    <Icon source="help-circle" size={28} color={theme.colors.outline} />
                  )}
                  {statusValue === 'completed' && (
                    <Icon source="check-circle" size={28} color="#22c55e" />
                  )}
                  {(statusValue === 'failed' || statusValue === 'expired') && (
                    <Icon source="alert-circle" size={28} color={theme.colors.error} />
                  )}
                </View>
              </Card.Content>

              {!isTestInstall && !isCCProvider && (statusValue === 'failed' || statusValue === 'expired') && (
                <Card.Actions>
                  <Button
                    compact
                    onPress={() => handleRetry(entry)}
                    loading={retrying.has(entry.nodeId)}
                    disabled={retrying.has(entry.nodeId)}
                    testID={`install-progress-retry-button-${entry.requestId}`}
                  >
                    Retry
                  </Button>
                </Card.Actions>
              )}
            </Card>
          );
        })}
        {isTestInstall &&
          installs
            .filter((entry) => statuses.get(entry.requestId) && isTerminalInstallStatus(statuses.get(entry.requestId)!.status))
            .map((entry) => <SendToForgeCard key={`forge-${entry.requestId}`} nodeId={entry.nodeId} requestId={entry.requestId} />)}
      </ScrollView>

      {(allDone || pollError) && (
        <View style={styles.footer}>
          {pollError && (
            <Button
              mode="outlined"
              onPress={handleCheckStatus}
              style={{ flex: 1, marginRight: 8 }}
              testID="install-progress-check-status-button"
            >
              Retry
            </Button>
          )}
          <Button
            mode="contained"
            onPress={() => navigation.popToTop()}
            style={{ flex: 1 }}
            testID="install-progress-done-button"
          >
            {allDone ? 'Done' : 'Back'}
          </Button>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 48 },
  header: { flexDirection: 'row', alignItems: 'center', paddingRight: 16, marginBottom: 16 },
  backButton: { marginLeft: 4 },
  title: { fontWeight: 'bold', flex: 1 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    marginBottom: 8,
  },
  errorText: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 100 },
  card: {},
  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  statusIcon: { marginLeft: 12 },
  footer: {
    flexDirection: 'row',
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    paddingBottom: 32,
  },
});

export default InstallProgressScreen;
