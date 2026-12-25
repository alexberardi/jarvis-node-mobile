import { useNavigation } from '@react-navigation/native';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Divider, Text, useTheme } from 'react-native-paper';

import { mcpUrl } from '../../api/mcpTokensApi';
import { useAuth } from '../../auth/AuthContext';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import AccessTokensSection, { CopyRow } from './AccessTokensScreen';
import ConnectorsSection from './ConnectorsScreen';

/**
 * OtherAppsScreen is Use Jarvis in other apps (jarvis-server docs/SIMPLE-SETUP.md; web
 * `pages/ConnectorsPage.tsx`): the apps Jarvis uses for the member (connectors) and the
 * assistants that use Jarvis (access tokens). Jarvis's MCP address is under Advanced. The
 * Connectors and AccessTokens routes both open it.
 */
const OtherAppsScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const fetching = useIsFetching({ predicate: (q) => ['connectors', 'mcp-tokens'].includes(String(q.queryKey[0])) }) > 0;
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['connectors', hh] }),
      qc.invalidateQueries({ queryKey: ['mcp-tokens', hh] }),
    ]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Use Jarvis in other apps" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={fetching} onRefresh={() => void refresh()} />}
        testID="other-apps-screen"
      >
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Let Jarvis use your other apps for you, and let other assistants use Jarvis.
        </Text>
        <ConnectorsSection />
        <Divider style={styles.divider} />
        <AccessTokensSection />
        <ScreenAdvanced id="other-apps">
          <CopyRow label="Jarvis's MCP address" value={mcpUrl()} testID="tokens-address" />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Add it to an assistant as a streamable HTTP server, with an access token as an Authorization: Bearer header.
          </Text>
        </ScreenAdvanced>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 16 },
  divider: { marginVertical: 16 },
});

export default OtherAppsScreen;
