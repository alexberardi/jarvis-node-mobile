import React from 'react';
import { StyleProp, TextStyle } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

/** "Or just say it: '…'": where asking Jarvis is easier than the form. */
export const SayIt = ({
  example,
  lead = 'Or just say it:',
  after,
  testID = 'say-it',
  style,
}: {
  example: string;
  lead?: string;
  after?: string;
  testID?: string;
  style?: StyleProp<TextStyle>;
}) => {
  const theme = useTheme();
  return (
    <Text testID={testID} variant="bodySmall" style={[{ color: theme.colors.onSurfaceVariant }, style]}>
      {lead} <Text variant="bodySmall" style={{ fontStyle: 'italic', color: theme.colors.onSurfaceVariant }}>“{example}”</Text>
      {after ?? ''}
    </Text>
  );
};
