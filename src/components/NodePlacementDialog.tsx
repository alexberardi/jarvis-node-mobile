import React, { useEffect, useState } from 'react';
import { Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';

import { nodeErrorMessage, updateNode, type NodeInfo } from '../api/nodeApi';
import RoomPicker from './RoomPicker';

/**
 * NodePlacementDialog moves a node to another room and, for a computer, renames it. The room is
 * where Jarvis thinks you are when you talk to that node ("the lights" means that room's lights).
 * It works while the node is offline: the server keeps both.
 */
const NodePlacementDialog: React.FC<{
  node: NodeInfo;
  visible: boolean;
  /** Computers are labelled by name; a Pi by its room, so it gets no name field. */
  showName: boolean;
  onDismiss: () => void;
  onSaved: (node: NodeInfo) => void;
}> = ({ node, visible, showName, onDismiss, onSaved }) => {
  const [name, setName] = useState(node.name ?? '');
  const [room, setRoom] = useState(node.room ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setName(node.name ?? '');
      setRoom(node.room ?? '');
      setError(null);
    }
  }, [visible, node.name, node.room]);

  const body = {
    ...(showName && name.trim() && name.trim() !== (node.name ?? '') ? { name: name.trim() } : {}),
    ...(room.trim() && room.trim() !== (node.room ?? '') ? { room: room.trim() } : {}),
  };
  const dirty = Object.keys(body).length > 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await updateNode(node.node_id, body));
    } catch (err) {
      setError(nodeErrorMessage(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={busy ? undefined : onDismiss} testID="node-placement-dialog">
        <Dialog.Title>{showName ? 'Rename or move' : 'Move to a room'}</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodySmall" style={{ marginBottom: 12 }}>
            Jarvis treats this room as where you are when you talk to this node.
          </Text>
          {showName && (
            <TextInput
              testID="node-placement-name"
              mode="outlined"
              dense
              label="Name"
              value={name}
              onChangeText={setName}
              maxLength={100}
              disabled={busy}
              style={{ marginBottom: 12 }}
            />
          )}
          {node.household_id ? (
            <RoomPicker testID="node-placement-room" householdId={node.household_id} value={room} onChange={setRoom} disabled={busy} />
          ) : null}
          {error && <HelperText type="error" visible>{error}</HelperText>}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={busy}>Cancel</Button>
          <Button testID="node-placement-save" onPress={save} loading={busy} disabled={busy || !dirty}>Save</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

export default NodePlacementDialog;
