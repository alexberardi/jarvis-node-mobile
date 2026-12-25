import { useNavigation } from '@react-navigation/native';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Card, List, Text, useTheme } from 'react-native-paper';

import { addonSearch, kindIcons, kindNames } from '../services/deviceSetup';
import type { LANKind } from '../types/SmartHome';
import KeyboardSafeView from './KeyboardSafeView';

/** One step of setting something up: a title, a sentence saying what it is for, and its main button. */
export const SetupScreen = ({ title, step, intro, footer, children, testID }: {
  title: string;
  /** "Jarvis speaker · 1 of 2" */
  step?: string;
  intro?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  testID?: string;
}) => {
  const navigation = useNavigation();
  const theme = useTheme();
  return (
    <KeyboardSafeView style={{ backgroundColor: theme.colors.background }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} testID="setup-back" />
        <Appbar.Content title={step ?? ''} titleStyle={styles.step} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID={testID}>
        <Text variant="headlineSmall" style={styles.title} accessibilityRole="header">{title}</Text>
        {intro && <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>{intro}</Text>}
        {children}
      </ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </KeyboardSafeView>
  );
};

/** A problem is a sentence and a button that fixes it; its technical detail goes under Advanced. */
export const Problem = ({ say, action = 'Try again', onPress, testID = 'setup-problem' }: {
  say: string;
  action?: string;
  onPress?: () => void;
  testID?: string;
}) => {
  const theme = useTheme();
  return (
    <Card mode="outlined" testID={testID}>
      <Card.Content style={styles.problem}>
        <Text variant="bodyMedium" style={{ color: theme.colors.error }}>{say}</Text>
        {onPress && <Button mode="outlined" onPress={onPress} testID={`${testID}-fix`}>{action}</Button>}
      </Card.Content>
    </Card>
  );
};

/** A scan found nothing to bring in: each kind needs the add-on that controls it (N12). */
export const NeedsAddons = ({ kinds }: { kinds: Exclude<LANKind, 'speaker'>[] }) => {
  const navigation = useNavigation<any>();
  return (
    <>
      {kinds.map((k) => (
        <List.Item
          key={k}
          testID={`needs-addon-${k}`}
          title={kindNames[k]}
          description="Install its add-on, then come back and try again."
          descriptionNumberOfLines={3}
          left={(props) => <List.Icon {...props} icon={kindIcons[k]} />}
          right={() => (
            <Button mode="contained-tonal" compact style={styles.addon} testID={`find-addon-${k}`}
              accessibilityLabel={`Find the ${kindNames[k]} add-on`}
              onPress={() => navigation.navigate('StoreTab', { screen: 'StoreBrowse', params: { q: addonSearch[k] } })}>
              Find it
            </Button>
          )}
        />
      ))}
    </>
  );
};

const styles = StyleSheet.create({
  step: { fontSize: 14 },
  content: { padding: 16, paddingTop: 0, gap: 12, paddingBottom: 32 },
  title: { fontWeight: 'bold' },
  footer: { padding: 16, paddingTop: 8 },
  problem: { gap: 12 },
  addon: { alignSelf: 'center' },
});
