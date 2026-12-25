import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Card, Icon, Text, useTheme } from 'react-native-paper';

import { configServiceUrl, getServerHealth } from '../../api/serverHealthApi';
import ScreenAdvanced from '../../components/ScreenAdvanced';

/**
 * UpdatesHealthScreen is Updates and health (jarvis-server docs/SIMPLE-SETUP.md; web
 * `pages/UpdatePage.tsx`), reached by the person who set up Jarvis (a superuser): whether the
 * server is working, in a sentence, and a button to check again. Checking for and installing
 * an update is the admin's superuser `/api`, served on jarvisd's own admin port only, which
 * the phone has no address for: the screen says to do it on the computer instead of guessing
 * one. Logs and traces stay on the web too.
 */
const UpdatesHealthScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const server = configServiceUrl();
  const q = useQuery({ queryKey: ['server-health', server], queryFn: getServerHealth, enabled: !!server, retry: false });
  const down = q.data ? Object.entries(q.data.services).filter(([, s]) => !s.healthy) : [];

  let icon = 'stethoscope';
  let tone = theme.colors.onSurface;
  let title = 'Checking Jarvis…';
  let detail = '';
  if (!server) {
    title = "Can't check from this phone";
    detail = 'This app has no address for your server.';
  } else if (q.isError) {
    icon = 'alert-outline';
    tone = theme.colors.error;
    title = "Couldn't reach your server";
    detail = 'Check that it is on and that this phone is on its network, then check again.';
  } else if (q.data && down.length === 0) {
    icon = 'check-circle-outline';
    tone = theme.colors.primary;
    title = 'Jarvis is working';
    detail = q.data.totalCount ? `All ${q.data.totalCount} of its parts answer.` : 'Your server answers.';
  } else if (q.data) {
    icon = 'alert-outline';
    tone = theme.colors.error;
    title = `${down.length} of ${q.data.totalCount} parts ${down.length === 1 ? "isn't" : "aren't"} answering`;
    detail = 'Open Jarvis on your computer to see why and fix it. The names are under Advanced.';
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Updates and health" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        testID="updates-health-screen"
      >
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Get new versions of Jarvis, and see that it's working. Nothing installs by itself.
        </Text>
        <Card mode="outlined" style={styles.card} testID="health-card">
          <Card.Content style={styles.gap}>
            <View style={styles.row}>
              {q.isLoading ? <ActivityIndicator size={20} /> : <Icon source={icon} size={22} color={tone} />}
              <Text variant="titleMedium" style={styles.flex} testID="health-title">{title}</Text>
            </View>
            {!!detail && (
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="health-detail">{detail}</Text>
            )}
          </Card.Content>
          {!!server && (
            <Card.Actions>
              <Button icon="refresh" onPress={() => void q.refetch()} loading={q.isFetching} disabled={q.isFetching} testID="health-check">
                Check again
              </Button>
            </Card.Actions>
          )}
        </Card>
        <Card mode="outlined" style={styles.card} testID="update-card">
          <Card.Content style={styles.gap}>
            <Text variant="titleMedium">Updates</Text>
            {!!q.data?.version && (
              <Text variant="bodyMedium" testID="update-version">This server runs Jarvis Automation {q.data.version}.</Text>
            )}
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="update-on-computer">
              Open Jarvis on your computer to check for an update and install it, under Updates and health.
            </Text>
          </Card.Content>
        </Card>
        <ScreenAdvanced id="updates">
          {!!server && (
            <View style={styles.gap}>
              <Text variant="labelMedium">Server address</Text>
              <Text variant="bodyMedium" selectable testID="updates-server-url">{server}</Text>
            </View>
          )}
          {q.data && Object.keys(q.data.services).length > 0 && (
            <View style={styles.gap} testID="health-parts">
              <Text variant="labelMedium">Parts</Text>
              {Object.entries(q.data.services)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([name, s]) => (
                  <View key={name} style={styles.row}>
                    <Icon source={s.healthy ? 'check' : 'close'} size={18}
                      color={s.healthy ? theme.colors.primary : theme.colors.error} />
                    <Text variant="bodyMedium" style={styles.flex}>{name}</Text>
                    {!s.healthy && !!s.error && (
                      <Text variant="bodySmall" style={{ color: theme.colors.error }}>{s.error}</Text>
                    )}
                  </View>
                ))}
            </View>
          )}
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Logs and traces are on Jarvis on your computer, under Updates and health, Advanced.
          </Text>
        </ScreenAdvanced>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  card: { marginBottom: 12 },
  gap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});

export default UpdatesHealthScreen;
