import React, { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, List } from 'react-native-paper';

/**
 * ScreenAdvanced is a screen's folded Advanced section (jarvis-server docs/SIMPLE-SETUP.md,
 * "Writing rules"): the technical bits a screen has (addresses, limits, write-only keys) stay
 * in here, folded until the person opens it. The web's twin is
 * `web/admin/src/components/settings/ScreenAdvanced.tsx`; the phone has no raw settings list,
 * so it shows only what the screen puts in it. `id` names its testIDs (`advanced-<id>`).
 */
const ScreenAdvanced = ({ id, children, title = 'Advanced' }: { id: string; children: ReactNode; title?: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <Card mode="outlined" style={styles.card} testID={`advanced-${id}`}>
      <List.Accordion
        title={title}
        expanded={open}
        onPress={() => setOpen(!open)}
        left={(props) => <List.Icon {...props} icon="tune-variant" />}
        testID={`advanced-${id}-toggle`}
        style={styles.header}
      >
        <View style={styles.body} testID={`advanced-${id}-body`}>
          {children}
        </View>
      </List.Accordion>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: 12, overflow: 'hidden' },
  header: { backgroundColor: 'transparent' },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
});

export default ScreenAdvanced;
