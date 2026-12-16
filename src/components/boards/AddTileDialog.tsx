import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Button, Dialog, List, Portal, Searchbar, TextInput } from 'react-native-paper';

import { TILE_SIZES, type BoardTile, type TileType } from '../../api/boardsApi';
import { DOMAIN_ICONS } from '../../screens/Devices/DevicesScreen';
import type { TileContext } from './BoardTile';

const TYPES: { type: TileType; label: string; icon: string }[] = [
  { type: 'device', label: 'Device', icon: 'lightbulb-outline' },
  { type: 'scene', label: 'Scene', icon: 'palette-outline' },
  { type: 'routine', label: 'Routine', icon: 'playlist-play' },
  { type: 'room', label: 'Room', icon: 'door' },
  { type: 'camera', label: 'Camera', icon: 'cctv' },
  { type: 'now_playing', label: 'Now playing', icon: 'music' },
  { type: 'inbox', label: 'Inbox', icon: 'inbox-outline' },
  { type: 'doorbell', label: 'Doorbell', icon: 'bell-ring-outline' },
  { type: 'heading', label: 'Heading', icon: 'format-header-pound' },
];

/** Favorites holds only small devices, routines and scenes (the server enforces it too). */
const FAVORITE_TYPES = new Set<TileType>(['device', 'scene', 'routine']);

type Item = { ref: string; title: string; icon: string };

/** The items one tile type can point at. */
export function itemsFor(type: TileType, ctx: Pick<TileContext, 'devices' | 'routines' | 'rooms'>): Item[] {
  const devices = [...ctx.devices.values()];
  const dev = (pred: (domain: string) => boolean) =>
    devices
      .filter((d) => pred(d.domain))
      .map((d) => ({ ref: d.id, title: d.room_name ? `${d.name} · ${d.room_name}` : d.name, icon: DOMAIN_ICONS[d.domain] ?? 'devices' }));
  let items: Item[];
  switch (type) {
    case 'device':
      items = dev((x) => x !== 'scene' && x !== 'camera');
      break;
    case 'scene':
      items = dev((x) => x === 'scene');
      break;
    case 'camera':
    case 'doorbell':
      items = dev((x) => x === 'camera');
      break;
    case 'routine':
      items = [...ctx.routines.values()].map((r) => ({ ref: r.id, title: r.name, icon: 'playlist-play' }));
      break;
    case 'room':
      items = [...ctx.rooms.values()].map((r) => ({ ref: r.id, title: r.name, icon: 'door' }));
      break;
    default:
      items = [];
  }
  return items.sort((a, b) => a.title.localeCompare(b.title));
}

interface Props {
  visible: boolean;
  favorites: boolean;
  ctx: Pick<TileContext, 'devices' | 'routines' | 'rooms'>;
  /** What the board already holds, so it isn't offered twice. */
  existing: BoardTile[];
  onAdd: (t: BoardTile) => void;
  onDismiss: () => void;
}

const AddTileDialog: React.FC<Props> = ({ visible, favorites, ctx, existing, onAdd, onDismiss }) => {
  const [type, setType] = useState<TileType | null>(null);
  const [query, setQuery] = useState('');
  const [heading, setHeading] = useState('');
  const close = () => {
    setType(null);
    setQuery('');
    setHeading('');
    onDismiss();
  };
  const add = (t: BoardTile) => {
    onAdd(t);
    close();
  };
  const items = useMemo(() => {
    if (!type) return [];
    const have = new Set(existing.filter((t) => t.type === type).map((t) => t.ref));
    const q = query.trim().toLowerCase();
    return itemsFor(type, ctx).filter((i) => !have.has(i.ref) && (!q || i.title.toLowerCase().includes(q)));
  }, [type, query, ctx, existing]);
  const size = (t: TileType) => (favorites ? 'small' : TILE_SIZES[t][0]);

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={close} style={styles.dialog} testID="add-tile-dialog">
        <Dialog.Title>{type ? TYPES.find((x) => x.type === type)?.label : 'Add tile'}</Dialog.Title>
        <Dialog.Content style={styles.content}>
          {!type &&
            TYPES.filter((x) => !favorites || FAVORITE_TYPES.has(x.type)).map((x) => (
              <List.Item
                key={x.type}
                testID={`add-tile-type-${x.type}`}
                title={x.label}
                left={(p) => <List.Icon {...p} icon={x.icon} />}
                onPress={() => (x.type === 'now_playing' || x.type === 'inbox' ? add({ type: x.type, size: 'wide' }) : setType(x.type))}
              />
            ))}
          {type === 'heading' && (
            <TextInput
              testID="add-tile-heading"
              label="Heading"
              value={heading}
              maxLength={60}
              autoFocus
              onChangeText={setHeading}
              onSubmitEditing={() => heading.trim() && add({ type: 'heading', size: 'full', text: heading.trim() })}
            />
          )}
          {type && type !== 'heading' && (
            <View style={styles.list}>
              <Searchbar placeholder="Search" value={query} onChangeText={setQuery} style={styles.search} />
              <FlatList
                data={items}
                keyExtractor={(i) => i.ref}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={<List.Item title="Nothing to add" disabled />}
                renderItem={({ item }) => (
                  <List.Item
                    testID={`add-tile-item-${item.ref}`}
                    title={item.title}
                    left={(p) => <List.Icon {...p} icon={item.icon} />}
                    onPress={() => add({ type, size: size(type), ref: item.ref })}
                  />
                )}
              />
            </View>
          )}
        </Dialog.Content>
        <Dialog.Actions>
          {type && <Button onPress={() => setType(null)}>Back</Button>}
          {type === 'heading' && (
            <Button
              testID="add-tile-heading-add"
              disabled={!heading.trim()}
              onPress={() => add({ type: 'heading', size: 'full', text: heading.trim() })}
            >
              Add
            </Button>
          )}
          <Button onPress={close}>Close</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  dialog: { maxHeight: '85%' },
  content: { paddingHorizontal: 8 },
  list: { maxHeight: 420 },
  search: { marginHorizontal: 8, marginBottom: 8 },
});

export default AddTileDialog;
