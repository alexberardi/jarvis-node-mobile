import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Button, Card, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { openChatWithDraft } from '../navigation/deepLinks';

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

interface SayItBoxProps {
  /** The field's label, the board's words ("Describe a routine"). */
  label: string;
  /** The button ("Make it"). */
  action: string;
  /** What the chat message starts with, so Jarvis knows what to make ("Make a routine: "). */
  lead: string;
  /** The line under the field: what happens next. */
  hint: string;
  /** An example ask for "Or just say it". */
  example: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * SayItBox is a screen's "describe it" box (jarvis-server docs/SIMPLE-SETUP.md writing rules, as
 * the web's SayIt.tsx): chat makes routines, jobs, skills and errands, so the box opens the chat
 * with the message drafted, to send.
 */
export const SayItBox = ({ label, action, lead, hint, example, testID = 'say-it', style }: SayItBoxProps) => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const [text, setText] = useState('');
  const go = () => {
    if (!text.trim()) return;
    openChatWithDraft(lead + text.trim());
    setText('');
    navigation.navigate('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
  };
  return (
    <Card mode="outlined" style={[styles.box, style]} testID={testID}>
      <Card.Content style={styles.boxContent}>
        <View style={styles.row}>
          <TextInput mode="outlined" dense label={label} value={text} onChangeText={setText} onSubmitEditing={go}
            returnKeyType="send" style={styles.input} testID={`${testID}-input`} />
          <Button mode="contained" onPress={go} disabled={!text.trim()} testID={`${testID}-go`} accessibilityLabel={`${action}: ${label}`}>
            {action}
          </Button>
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{hint}</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>Or just say it: “{example}”</Text>
      </Card.Content>
    </Card>
  );
};

interface AdvancedProps {
  /** What is inside, in a few words ("Step editor and raw steps"). */
  summary: string;
  children: React.ReactNode;
  /** Open from the start (the step editor of a routine built with it), or opened when it turns true. */
  open?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Advanced is a screen's fold for everything technical, closed until opened. */
export const Advanced = ({ summary, children, open = false, testID = 'advanced', style }: AdvancedProps) => {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(open);
  useEffect(() => {
    if (open) setExpanded(true);
  }, [open]);
  return (
    <View style={style}>
      <TouchableRipple onPress={() => setExpanded((e) => !e)} accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={`Advanced: ${summary}`} testID={testID} style={styles.summary}>
        <View style={styles.row}>
          <MaterialCommunityIcons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={theme.colors.onSurfaceVariant} />
          <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
            <Text variant="bodySmall" style={[styles.bold, { color: theme.colors.onSurface }]}>Advanced</Text> · {summary}
          </Text>
        </View>
      </TouchableRipple>
      {expanded && <View style={styles.inside}>{children}</View>}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { marginBottom: 12 },
  boxContent: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1 },
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  summary: { minHeight: 40, justifyContent: 'center', borderRadius: 8 },
  inside: { gap: 12, marginTop: 4 },
});
