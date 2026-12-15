import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text, useTheme } from 'react-native-paper';

import { downloadInboxFile, InboxFile, shareMedia } from '../../services/inboxMediaService';

const sizeOf = (bytes?: number): string => {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const kindOf = (name: string): string => {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1];
  return ext ? ext.toUpperCase() : 'File';
};

/**
 * An item's files (an errand's downloads), by name and size. Download fetches the file only
 * then and opens the share sheet, to save it to Files or open it in another app.
 */
const InboxFiles: React.FC<{ files: InboxFile[] }> = ({ files }) => {
  const theme = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  if (files.length === 0) return null;

  const open = async (f: InboxFile) => {
    setBusy(f.id);
    setFailed(null);
    try {
      const uri = await downloadInboxFile(f);
      if (!(await shareMedia(uri, f.mime_type))) setFailed(`Couldn't open ${f.name} on this phone.`);
    } catch {
      setFailed(`Couldn't download ${f.name}.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.list}>
      {files.map((f) => (
        <View
          key={f.id}
          testID={`inbox-file-${f.id}`}
          style={[styles.row, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}
        >
          <Icon source="file-document-outline" size={24} color={theme.colors.onSurfaceVariant} />
          <View style={styles.text}>
            <Text variant="bodyMedium" numberOfLines={1} ellipsizeMode="middle">
              {f.name}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {[kindOf(f.name), sizeOf(f.size_bytes)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Button
            compact
            mode="outlined"
            icon="download"
            loading={busy === f.id}
            disabled={busy !== null}
            onPress={() => void open(f)}
            accessibilityLabel={`Download ${f.name}`}
          >
            Download
          </Button>
        </View>
      ))}
      {failed ? (
        <Text variant="bodySmall" style={{ color: theme.colors.error }} accessibilityLiveRegion="polite">
          {failed}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  list: { marginTop: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 8 },
  text: { flex: 1, minWidth: 0 },
});

export default InboxFiles;
