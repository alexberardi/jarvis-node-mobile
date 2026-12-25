/**
 * The brain-down banner above every screen (jarvis-server SIMPLE-SETUP N7, the BrainProblem
 * mockup): while the live cloud brain refuses requests, it says why in plain words and offers the
 * fixes. Only whoever set Jarvis up sees it (the server sends the problem to the superuser only);
 * it hides when the call fails, since ConnectionBanner already says the server is unreachable.
 *
 * "Switch to this computer for now" stays on the web app: the phone can't tell whether that
 * computer can run a brain.
 */

import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Icon, Text, useTheme } from 'react-native-paper';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrainProblem, brainPageUrl, getBrainProblem } from '../api/brainApi';
import { useAuth } from '../auth/AuthContext';

const POLL_MS = 60_000;

/**
 * BrainBanner wraps the navigator (children): while it shows, it takes the status bar's inset
 * itself and gives the screens below a top inset of 0, so headers that read the insets
 * (Appbar.Header) don't pad again. The wrapper is always there, so the navigator never remounts.
 */
const BrainBanner = ({ children }: { children?: React.ReactNode }) => {
  const insets = useSafeAreaInsets();
  const { state } = useAuth();
  const { data: p } = useQuery({
    queryKey: ['brain-problem'],
    queryFn: getBrainProblem,
    enabled: state.isAuthenticated,
    refetchInterval: POLL_MS,
    retry: false,
  });
  const shown = state.isAuthenticated && p ? p : null;
  return (
    <>
      {shown && <Banner p={shown} top={insets.top} />}
      <SafeAreaInsetsContext.Provider value={shown ? { ...insets, top: 0 } : insets}>{children}</SafeAreaInsetsContext.Provider>
    </>
  );
};

const Banner = ({ p, top }: { p: BrainProblem; top: number }) => {
  const theme = useTheme();
  const credit = p.kind === 'credit' && !!p.billing_url && !!p.company;
  const brainPage = brainPageUrl();
  const open = (url: string) => Linking.openURL(url).catch(() => {});

  return (
    // Above the navigator, so it clears the status bar itself.
    <View style={{ paddingTop: top, backgroundColor: theme.colors.background }}>
      <View
        testID="brain-banner"
        accessibilityRole="alert"
        style={[styles.container, { backgroundColor: theme.colors.errorContainer }]}
      >
        <View style={styles.titleRow}>
          <Icon source="brain" size={20} color={theme.colors.error} />
          <Text variant="titleMedium" style={[styles.title, { color: theme.colors.error }]}>
            Jarvis can't think right now
          </Text>
        </View>
        <Text variant="bodyMedium" style={{ color: theme.colors.onErrorContainer }}>
          {p.reason} Until it's fixed, Jarvis can still turn on lights, set timers and play music, but can't
          answer questions.
        </Text>
        <View style={styles.actions}>
          {credit && (
            <Button
              testID="brain-banner-credit"
              mode="contained"
              buttonColor={theme.colors.error}
              textColor={theme.colors.onError}
              onPress={() => open(p.billing_url!)}
            >
              Add credit at {p.company}
            </Button>
          )}
          {brainPage && (
            <Button
              testID="brain-banner-brain"
              mode={credit ? 'outlined' : 'contained'}
              buttonColor={credit ? theme.colors.surface : theme.colors.error}
              textColor={credit ? theme.colors.onSurface : theme.colors.onError}
              onPress={() => open(brainPage)}
            >
              Use a different brain
            </Button>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 12,
    marginTop: 8,
    padding: 14,
    borderRadius: 16,
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});

export default BrainBanner;
