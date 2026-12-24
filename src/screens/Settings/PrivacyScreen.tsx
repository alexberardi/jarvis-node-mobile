import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, List, Text, useTheme } from 'react-native-paper';

import HouseholdSwitches, { useHouseholdSettings } from '../../components/HouseholdSwitches';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import type { RootStackParamList } from '../../navigation/types';

/**
 * PrivacyScreen is Privacy (jarvis-server docs/SIMPLE-SETUP.md; web `pages/PrivacyPage.tsx`):
 * what Jarvis remembers and what it sends outside the home, as the household's switches. The
 * web's push switch (the relay) is install-wide and superuser-only through the admin's
 * settings API, which the phone doesn't use, so it stays on the web.
 */
const PrivacyScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const theme = useTheme();
  const { query } = useHouseholdSettings();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Privacy" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => query.refetch()} />}
        testID="privacy-screen"
      >
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          What Jarvis remembers about your home, and what it sends outside it.
        </Text>
        <HouseholdSwitches id="privacy-remembers" title="What Jarvis remembers" keys={['memory.enabled', 'memory.extraction_enabled']}>
          <List.Item
            testID="privacy-memories-row"
            title="See what it remembers"
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate('Memories')}
            style={styles.row}
          />
        </HouseholdSwitches>
        <HouseholdSwitches id="privacy-shares" title="What Jarvis shares" keys={['web_search.enabled', 'pantry.enabled']} />
        <ScreenAdvanced id="privacy">
          <HouseholdSwitches id="privacy-advanced" title="Research" keys={['web_scraping.allow_external']} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="privacy-push-note">
            Whether notifications reach phones through a push service is set for the whole server, on Jarvis on your
            computer.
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
  row: { paddingHorizontal: 0 },
});

export default PrivacyScreen;
