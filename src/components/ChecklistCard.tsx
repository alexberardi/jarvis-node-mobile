import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Divider, Icon, Text, useTheme } from 'react-native-paper';

import type { ChecklistId, ChecklistItem } from '../utils/checklist';

interface Props {
  items: ChecklistItem[];
  done: number;
  total: number;
  onOpen: (id: ChecklistId) => void;
  onHide: () => void;
}

/** Get more out of Jarvis: the member home's checklist, as on the web dashboard. */
const ChecklistCard = ({ items, done, total, onOpen, onHide }: Props) => {
  const theme = useTheme();
  return (
    <Card style={styles.card} testID="checklist-card">
      <Card.Content>
        <View style={styles.head}>
          <Text variant="titleMedium" style={styles.title}>
            Get more out of Jarvis
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="checklist-count">
            {`${done} of ${total}`}
          </Text>
        </View>
        {items.map((it, i) => (
          <React.Fragment key={it.id}>
            {i > 0 && <Divider />}
            <View
              style={[styles.row, it.locked && styles.locked]}
              testID={`checklist-item-${it.id}`}
              accessibilityState={{ disabled: it.locked }}
            >
              <View
                style={[
                  styles.tick,
                  it.done
                    ? { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary }
                    : { borderColor: theme.colors.outline },
                ]}
              >
                {it.done && <Icon source="check" size={14} color={theme.colors.onPrimary} />}
              </View>
              <View style={styles.text}>
                <Text variant="bodyLarge" style={it.done ? { color: theme.colors.onSurfaceVariant } : undefined}>
                  {it.name}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {it.line2}
                </Text>
              </View>
              {it.cta && (
                <Button mode="outlined" compact onPress={() => onOpen(it.id)} testID={`checklist-cta-${it.id}`}>
                  {it.cta}
                </Button>
              )}
            </View>
          </React.Fragment>
        ))}
        <View style={styles.foot}>
          <Text variant="bodySmall" style={[styles.footText, { color: theme.colors.onSurfaceVariant }]}>
            Each one is also under Settings, so nothing is lost if you hide this.
          </Text>
          <Button compact onPress={onHide} testID="checklist-hide">
            Hide for now
          </Button>
        </View>
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: 16 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  title: { fontWeight: 'bold' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  tick: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  locked: { opacity: 0.5 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  footText: { flex: 1 },
});

export default ChecklistCard;
