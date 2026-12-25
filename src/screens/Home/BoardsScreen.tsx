import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SayIt } from '../../components/SayIt';
import { Badge, Button, Dialog, Icon, IconButton, Portal, Snackbar, Text, TextInput, useTheme } from 'react-native-paper';
import Menu from '../../components/Menu';

import {
  Board,
  BoardList,
  BoardTile as Tile,
  createBoard,
  deleteBoard,
  FAVORITES_ID,
  getTileData,
  layoutRows,
  moveTile,
  nextSize,
  packageSize,
  selectBoard,
  tileKey,
  TILE_SIZES,
  tileDataKey,
  type PackageTileEntry,
  type TileSize,
} from '../../api/boardsApi';
import { getUnreadCount } from '../../api/inboxApi';
import { listRoutines } from '../../api/routineApi';
import { getSmartHomeConfig, listDevices, listRooms } from '../../api/smartHomeApi';
import { useAuth } from '../../auth/AuthContext';
import AddTileDialog from '../../components/boards/AddTileDialog';
import BoardTile, { ownTitle, TILE_POLL_MS, TileContext, tileIcon, tileTitle } from '../../components/boards/BoardTile';
import Draggable, { type DragHandlers } from '../../components/Draggable';
import YouAvatar from '../../components/YouAvatar';
import { boardsKey, putBoardInCache, useBoards, useSaveBoard } from '../../hooks/useBoards';
import { nodeDisplayName } from '../../utils/nodeKind';
import { hitTest, type Rect } from '../../utils/roomLayout';

const VIRTUAL_FAVORITES: Board = {
  id: FAVORITES_ID, kind: 'favorites', name: 'Favorites', visibility: 'private',
  owner_user_id: 0, can_edit: true, tiles: [], updated_at: '',
};

interface Draft {
  name: string;
  visibility: Board['visibility'];
  tiles: Tile[];
  /** Created by + New board in this Arrange session: Cancel removes it (Q8d). */
  isNew: boolean;
}

interface Props {
  /** Shows the chat (the robot icon, Q1b). */
  onOpenChat: () => void;
  /** False while the chat covers Boards: stop polling. */
  visible: boolean;
}

/** Home's Boards view: the board dropdown, the tile grid, and Arrange mode (BOARDS.md). */
const BoardsScreen: React.FC<Props> = ({ onOpenChat, visible }) => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const qc = useQueryClient();
  const { state: auth } = useAuth();
  const hh = auth.activeHouseholdId;
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);

  const boards = useBoards();
  const save = useSaveBoard();
  const devices = useQuery({ queryKey: ['devices', hh], queryFn: () => listDevices(hh!), enabled: !!hh, staleTime: 30_000 });
  const routines = useQuery({ queryKey: ['routines', hh], queryFn: () => listRoutines(hh!), enabled: !!hh, staleTime: 30_000 });
  const rooms = useQuery({ queryKey: ['rooms', hh], queryFn: () => listRooms(hh!), enabled: !!hh, staleTime: 30_000 });

  const [snack, setSnack] = useState('');
  const [unread, setUnread] = useState(0);
  useFocusEffect(
    useCallback(() => {
      getUnreadCount().then(setUnread).catch(() => {});
    }, []),
  );

  const list = boards.data?.boards ?? [];
  const fav = list.find((b) => b.id === FAVORITES_ID) ?? VIRTUAL_FAVORITES;
  const custom = list.filter((b) => b.id !== FAVORITES_ID);
  const [picked, setPicked] = useState<string | null>(null);
  const currentId = picked ?? boards.data?.last_board_id ?? FAVORITES_ID;
  const board = list.find((b) => b.id === currentId) ?? fav;

  const [menuOpen, setMenuOpen] = useState(false);
  const pick = (id: string) => {
    setMenuOpen(false);
    setPicked(id);
    if (hh) {
      qc.setQueryData<BoardList>(boardsKey(hh), (old) => (old ? { ...old, last_board_id: id } : old));
      selectBoard(hh, id).catch(() => {});
    }
  };

  // ── Arrange ────────────────────────────────────────────────────────────────
  const [draft, setDraft] = useState<Draft | null>(null);
  const arranging = draft !== null;
  const [selected, setSelected] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState<null | 'new' | 'rename'>(null);
  const [nameInput, setNameInput] = useState('');
  // Renaming a tile on this board (Q22): its index and the name being typed.
  const [titling, setTitling] = useState<{ i: number; value: string } | null>(null);
  const isFav = board.id === FAVORITES_ID;

  const startArrange = (b: Board, isNew = false) => {
    setSelected(null);
    setDraft({ name: b.name, visibility: b.visibility, tiles: b.tiles, isNew });
  };
  const cancel = async () => {
    const d = draft;
    setDraft(null);
    setSelected(null);
    if (d?.isNew && hh) {
      await deleteBoard(hh, board.id).catch(() => {});
      qc.setQueryData<BoardList>(boardsKey(hh), (old) => (old ? { ...old, boards: old.boards.filter((x) => x.id !== board.id) } : old));
      pick(FAVORITES_ID);
    }
  };
  const done = async () => {
    if (!draft) return;
    try {
      await save.mutateAsync({ id: board.id, body: { name: draft.name, visibility: draft.visibility, tiles: draft.tiles } });
      setDraft(null);
      setSelected(null);
    } catch (e: any) {
      setSnack(e?.response?.data?.detail ?? (e instanceof Error ? e.message : 'Could not save the board'));
    }
  };
  const tapInArrange = (i: number) => {
    if (selected === null) return setSelected(i);
    if (selected !== i) setDraft((d) => (d ? { ...d, tiles: moveTile(d.tiles, selected, i) } : d));
    setSelected(null);
  };
  const removeAt = (i: number) => {
    setSelected(null);
    setDraft((d) => (d ? { ...d, tiles: d.tiles.filter((_, j) => j !== i) } : d));
  };
  const saveTitle = () => {
    if (!titling) return;
    const title = titling.value.trim() || undefined;
    setDraft((d) => (d ? { ...d, tiles: d.tiles.map((t, j) => (j === titling.i ? { ...t, title } : t)) } : d));
    setTitling(null);
  };
  const resizeAt = (i: number) =>
    setDraft((d) => (d ? { ...d, tiles: d.tiles.map((t, j) => (j === i ? { ...t, size: nextSize(t, sizesOf(t)) } : t)) } : d));
  const removeBoard = () =>
    Alert.alert('Delete board?', `Delete "${board.name}"${board.visibility === 'household' ? ' for everyone in the household' : ''}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!hh) return;
          try {
            await deleteBoard(hh, board.id);
            qc.setQueryData<BoardList>(boardsKey(hh), (old) => (old ? { ...old, boards: old.boards.filter((x) => x.id !== board.id) } : old));
            setDraft(null);
            pick(FAVORITES_ID);
          } catch (e: any) {
            setSnack(e?.response?.data?.detail ?? 'Could not delete the board');
          }
        },
      },
    ]);
  const submitName = async () => {
    const name = nameInput.trim();
    if (!name || !hh) return;
    const mode = naming;
    setNaming(null);
    if (mode === 'rename') return setDraft((d) => (d ? { ...d, name } : d));
    try {
      const b = await createBoard(hh, { name, visibility: 'private', tiles: [] });
      qc.setQueryData<BoardList>(boardsKey(hh), (old) => putBoardInCache(old, b));
      pick(b.id);
      startArrange(b, true);
      setAdding(true);
    } catch (e: any) {
      setSnack(e?.response?.data?.detail ?? 'Could not create the board');
    }
  };

  // Drag a tile onto another's place: press and hold, as in the room designer.
  const cells = useRef<Record<string, View | null>>({});
  const rects = useRef<Record<string, Rect>>({});
  const container = useRef<View>(null);
  const origin = useRef({ x: 0, y: 0 });
  const ghost = useRef(new Animated.ValueXY()).current;
  const [dragging, setDragging] = useState<{ title: string; icon: string } | null>(null);
  const dragHandlers = useRef<DragHandlers<number>>({ start: () => {}, move: () => {}, end: () => {} });
  const heldIndex = useRef<number | null>(null);

  // Package tiles' data, one request per board (jarvis-server docs/PACKAGE-TILES.md 4b).
  const live = focused && foreground && visible && !arranging;
  const hasPackages = board.tiles.some((t) => t.type === 'package' || t.type === 'chart' || t.type === 'inbox' || t.type === 'doorbell');
  const tileData = useQuery({
    queryKey: tileDataKey(hh ?? '', board.id),
    queryFn: () => getTileData(hh!, board.id),
    enabled: !!hh && hasPackages && !arranging,
    staleTime: 5_000,
    retry: 0,
    refetchInterval: (q) => (!live ? false : q.state.data?.some((e) => e.state === 'loading') ? 2_000 : TILE_POLL_MS),
  });
  const packages = useMemo(() => new Map((tileData.data ?? []).map((e) => [e.index, e])), [tileData.data]);
  // By ref, not index: Arrange moves tiles, and a tile's sizes are its declaration's.
  // A per-node tile (a built-in's, B2) reads one node: Arrange picks it among the nodes offering
  // it, and with two or more its name follows the tile's title.
  const config = useQuery({
    queryKey: ['smartHomeConfig', hh],
    queryFn: () => getSmartHomeConfig(hh!),
    enabled: !!hh && hasPackages,
  });
  const [nodeMenu, setNodeMenu] = useState<number | null>(null);
  const householdNodes = config.data?.nodes ?? [];
  const nodeLabel = (id?: string) => {
    const n = householdNodes.find((x) => x.node_id === id);
    return n ? nodeDisplayName(n) : undefined;
  };
  const perNode = new Map<string, { offering: string[]; fallback?: string }>();
  for (const e of tileData.data ?? []) {
    if (!e.per_node) continue;
    const p = perNode.get(e.ref) ?? { offering: e.nodes ?? [] };
    // The default is what a tile with no node of its own reads.
    if (!board.tiles[e.index]?.node) p.fallback = e.node;
    perNode.set(e.ref, p);
  }
  const nodeChoice = (t: Tile) => {
    const p = t.type === 'package' && t.ref ? perNode.get(t.ref) : undefined;
    if (!p || (p.offering.length < 2 && !t.node)) return undefined;
    const ids = t.node && !p.offering.includes(t.node) ? [...p.offering, t.node] : p.offering;
    return { ids, fallback: nodeLabel(p.fallback) };
  };
  const titled = (e?: PackageTileEntry) => {
    const name = e?.per_node && (e.nodes?.length ?? 0) > 1 ? nodeLabel(e.node) : undefined;
    return e && name && e.title ? { ...e, title: `${e.title} · ${name}` } : e;
  };
  const setNodeAt = (i: number, node?: string) => {
    setNodeMenu(null);
    setDraft((d) => (d ? { ...d, tiles: d.tiles.map((t, j) => (j === i ? { ...t, node } : t)) } : d));
  };
  const sizesOf = (t: Tile): TileSize[] =>
    t.type === 'package' ? (tileData.data?.find((e) => e.ref === t.ref)?.sizes ?? []) : (TILE_SIZES[t.type] ?? []);

  const ctx: TileContext = useMemo(
    () => ({
      householdId: hh ?? '',
      boardId: board.id,
      live,
      devices: new Map((devices.data ?? []).map((d) => [d.id, d])),
      routines: new Map((routines.data ?? []).map((r) => [r.id, r])),
      rooms: new Map((rooms.data ?? []).map((r) => [r.id, r])),
      loaded: devices.isFetched && routines.isFetched && rooms.isFetched,
      notify: setSnack,
      openDevice: (d) => navigation.navigate('DeviceEdit', { deviceId: d.id, householdId: d.household_id }),
      openCamera: (d) => navigation.navigate('CameraView', { deviceId: d.id, householdId: d.household_id, deviceName: d.name }),
      openNowPlaying: () => navigation.navigate('NowPlaying'),
      packages: tileData.data,
      refreshPackages: () => qc.invalidateQueries({ queryKey: tileDataKey(hh ?? '', board.id) }),
    }),
    [hh, live, board.id, tileData.data, qc, devices.data, routines.data, rooms.data,
      devices.isFetched, routines.isFetched, rooms.isFetched, navigation],
  );

  const tiles = draft?.tiles ?? board.tiles;
  dragHandlers.current = {
    start: (i, x, y) => {
      heldIndex.current = i;
      setSelected(null);
      setDragging({ title: tileTitle(tiles[i], ctx), icon: tileIcon(tiles[i], ctx) });
      rects.current = {};
      container.current?.measureInWindow((cx, cy) => {
        origin.current = { x: cx, y: cy };
        ghost.setValue({ x: x - cx, y: y - cy });
      });
      for (const [k, v] of Object.entries(cells.current)) {
        v?.measureInWindow((rx, ry, width, height) => {
          rects.current[k] = { x: rx, y: ry, width, height };
        });
      }
    },
    move: (x, y) => ghost.setValue({ x: x - origin.current.x, y: y - origin.current.y }),
    end: (at) => {
      setDragging(null);
      const from = heldIndex.current;
      heldIndex.current = null;
      const k = at ? hitTest(rects.current, at.x, at.y) : null;
      if (from === null || k === null) return;
      const to = Number(k);
      setDraft((d) => (d ? { ...d, tiles: moveTile(d.tiles, from, to) } : d));
    },
  };

  const refreshing = boards.isRefetching || devices.isRefetching;
  const onRefresh = () => {
    boards.refetch();
    devices.refetch();
    routines.refetch();
    rooms.refetch();
    qc.invalidateQueries({ queryKey: ['deviceState', hh] });
    qc.invalidateQueries({ queryKey: ['playback', hh] });
    if (hasPackages) tileData.refetch();
  };

  const renderCell = (i: number) => {
    const t = tiles[i];
    const key = String(i);
    if (!arranging) {
      return (
        <View key={tileKey(t, i)} style={styles.cell}>
          <BoardTile
            tile={t}
            ctx={ctx}
            testID={`board-tile-${i}`}
            onRemove={board.can_edit ? () => removeTileNow(i) : undefined}
            pkg={titled(packages.get(i))}
            index={i}
          />
        </View>
      );
    }
    const isSel = selected === i;
    const canResize = !isFav && sizesOf(t).length > 1;
    const next = nextSize(t, sizesOf(t));
    const choice = nodeChoice(t);
    const defaultLabel = choice?.fallback;
    return (
      <View key={tileKey(t, i)} style={styles.cell} ref={(v) => { cells.current[key] = v; }} collapsable={false}>
        <Draggable payload={i} handlers={dragHandlers}>
          <Pressable
            testID={`arrange-tile-${i}`}
            onPress={() => tapInArrange(i)}
            accessibilityLabel={`${tileTitle(t, ctx)}. ${selected === null ? 'Tap to move' : isSel ? 'Selected' : 'Tap to move here'}`}
            style={[
              styles.arrangeTile,
              t.type === 'heading' && styles.arrangeHeading,
              t.size === 'large' && styles.large,
              {
                borderColor: isSel ? theme.colors.primary : theme.colors.outlineVariant,
                backgroundColor: isSel ? theme.colors.primaryContainer : theme.colors.elevation.level1,
              },
            ]}
          >
            <View style={styles.arrangeHead}>
              <Icon source={tileIcon(t, ctx)} size={20} color={theme.colors.onSurfaceVariant} />
              <View style={styles.arrangeActions}>
                {t.type !== 'heading' && t.type !== 'now_playing' && (
                  <IconButton
                    testID={`arrange-title-${i}`}
                    icon="pencil-outline"
                    size={18}
                    style={styles.mini}
                    accessibilityLabel={`Rename ${tileTitle(t, ctx)}`}
                    onPress={() => setTitling({ i, value: t.title ?? '' })}
                  />
                )}
                {canResize && (
                  <IconButton
                    testID={`arrange-resize-${i}`}
                    icon={next === 'wide' ? 'arrow-expand-horizontal' : next === 'large' ? 'arrow-expand' : 'arrow-collapse'}
                    size={18}
                    style={styles.mini}
                    accessibilityLabel={`Size: ${t.size}. Change size`}
                    onPress={() => resizeAt(i)}
                  />
                )}
                <IconButton
                  testID={`arrange-remove-${i}`}
                  icon="close"
                  size={18}
                  style={styles.mini}
                  accessibilityLabel={isFav ? `Un-star ${tileTitle(t, ctx)}` : `Remove ${tileTitle(t, ctx)}`}
                  onPress={() => removeAt(i)}
                />
              </View>
            </View>
            <Text variant="titleSmall" numberOfLines={1}>{tileTitle(t, ctx)}</Text>
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>{t.type.replace('_', ' ')} · {t.size}</Text>
            {choice && (
              <Menu
                visible={nodeMenu === i}
                onDismiss={() => setNodeMenu(null)}
                anchor={
                  <Pressable
                    testID={`arrange-node-${i}`}
                    onPress={() => setNodeMenu(i)}
                    style={styles.nodePick}
                    accessibilityRole="button"
                    accessibilityLabel={`Reads from: ${(t.node && nodeLabel(t.node)) || 'default'}. Change`}
                  >
                    <Icon source="server" size={14} color={theme.colors.primary} />
                    <Text variant="labelSmall" numberOfLines={1} style={{ color: theme.colors.primary, flexShrink: 1 }}>
                      {(t.node && nodeLabel(t.node)) || (defaultLabel ? `Default (${defaultLabel})` : 'Default')}
                    </Text>
                  </Pressable>
                }
              >
                <Menu.Item
                  testID={`node-option-${i}-default`}
                  title={defaultLabel ? `Default (${defaultLabel})` : 'Default'}
                  trailingIcon={!t.node ? 'check' : undefined}
                  onPress={() => setNodeAt(i, undefined)}
                />
                {choice.ids.map((id) => (
                  <Menu.Item
                    key={id}
                    testID={`node-option-${i}-${id}`}
                    title={nodeLabel(id) ?? id.slice(0, 8)}
                    trailingIcon={t.node === id ? 'check' : undefined}
                    onPress={() => setNodeAt(i, id)}
                  />
                ))}
              </Menu>
            )}
          </Pressable>
        </Draggable>
      </View>
    );
  };

  // A Removed tile's delete outside Arrange: save straight away.
  const removeTileNow = (i: number) =>
    save
      .mutateAsync({ id: board.id, body: { name: board.name, visibility: board.visibility, tiles: board.tiles.filter((_, j) => j !== i) } })
      .catch(() => setSnack('Could not remove the tile'));

  // A package tile flows at the size its shape allows (packageSize), outside Arrange.
  const shown = arranging ? tiles : tiles.map((t, i) => (t.type === 'package' ? { ...t, size: packageSize(t, packages.get(i)) } : t));
  const rows = layoutRows(shown);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]} testID="boards-screen">
      <View style={[styles.header, { borderBottomColor: theme.colors.outlineVariant }]}>
        <View style={styles.titleRow}>
        {!arranging && <YouAvatar />}
        <Menu
          visible={menuOpen}
          onDismiss={() => setMenuOpen(false)}
          anchor={
            <Pressable
              testID="board-picker"
              onPress={() => !arranging && setMenuOpen(true)}
              style={styles.picker}
              accessibilityRole="button"
              accessibilityLabel={`Board: ${board.name}. Change board`}
            >
              <Text variant="headlineSmall" style={styles.title} numberOfLines={1}>
                {draft?.name ?? board.name}
              </Text>
              {!arranging && <Icon source="chevron-down" size={22} />}
            </Pressable>
          }
        >
          {[fav, ...custom].map((b) => (
            <Menu.Item
              key={b.id}
              testID={`board-option-${b.id}`}
              title={b.name}
              leadingIcon={b.id === FAVORITES_ID ? 'star' : b.visibility === 'household' ? 'account-group' : 'view-grid-outline'}
              trailingIcon={b.id === board.id ? 'check' : undefined}
              onPress={() => pick(b.id)}
            />
          ))}
          <Menu.Item
            testID="board-new"
            title="New board"
            leadingIcon="plus"
            onPress={() => {
              setMenuOpen(false);
              setNameInput('');
              setNaming('new');
            }}
          />
        </Menu>
        </View>
        <View style={styles.headerActions}>
          {arranging ? (
            <>
              <Button testID="arrange-cancel" compact onPress={cancel}>Cancel</Button>
              <Button testID="arrange-done" compact mode="contained" loading={save.isPending} onPress={done}>Done</Button>
            </>
          ) : (
            <>
              {board.can_edit && (
                <IconButton testID="board-arrange" icon="pencil-outline" size={22} accessibilityLabel="Arrange" onPress={() => startArrange(board)} />
              )}
              <IconButton testID="home-open-chat" icon="robot-outline" size={22} accessibilityLabel="Open chat" onPress={onOpenChat} />
              <View>
                <IconButton
                  icon="bell-outline"
                  size={22}
                  testID="inbox-button"
                  accessibilityLabel="Inbox"
                  onPress={() => navigation.navigate('Inbox', { screen: 'InboxList' })}
                />
                {unread > 0 && <Badge size={16} style={styles.badge}>{unread > 99 ? '99+' : unread}</Badge>}
              </View>
            </>
          )}
        </View>
      </View>

      {arranging && !isFav && draft && (
        <View style={styles.toolbar}>
          <Button testID="arrange-rename" compact icon="rename-box" onPress={() => { setNameInput(draft.name); setNaming('rename'); }}>
            Rename
          </Button>
          <Button
            testID="arrange-visibility"
            compact
            icon={draft.visibility === 'household' ? 'account-group' : 'lock-outline'}
            onPress={() => setDraft((d) => (d ? { ...d, visibility: d.visibility === 'household' ? 'private' : 'household' } : d))}
          >
            {draft.visibility === 'household' ? 'Household' : 'Only me'}
          </Button>
          <Button testID="arrange-delete" compact icon="delete-outline" textColor={theme.colors.error} onPress={removeBoard}>
            Delete
          </Button>
        </View>
      )}
      {arranging && (
        <Text variant="bodySmall" style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
          {selected === null ? 'Tap a tile, then tap where it goes. Or press and hold to drag.' : 'Now tap where it goes.'}
        </Text>
      )}

      <ScrollView
        testID="board-scroll"
        contentContainerStyle={styles.grid}
        refreshControl={arranging ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        scrollEnabled={!dragging}
      >
        <View ref={container} collapsable={false} style={styles.gridInner}>
          {rows.map((r) => (
            <View key={r.join('-')} style={styles.row}>
              {r.map(renderCell)}
              {r.length === 1 && shown[r[0]].size === 'small' && <View style={styles.cell} />}
            </View>
          ))}
          {tiles.length === 0 && !arranging && (
            <View style={styles.empty} testID="board-empty">
              <Icon source={isFav ? 'star-outline' : 'view-grid-plus-outline'} size={40} color={theme.colors.onSurfaceVariant} />
              <Text variant="bodyLarge" style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}>
                {isFav
                  ? 'Star devices, routines and scenes to add them here.'
                  : board.can_edit
                    ? 'This board is empty. Tap the pencil to add tiles.'
                    : 'This board is empty.'}
              </Text>
            </View>
          )}
          {!arranging && board.can_edit && (
            <SayIt
              testID="board-say-it"
              lead="Change it by asking:"
              example="Add the laundry status to this board"
              after=", or press the pencil to move tiles around."
              style={styles.sayIt}
            />
          )}
          {arranging && (
            <Button testID="arrange-add-tile" icon="plus" mode="outlined" style={styles.add} onPress={() => setAdding(true)}>
              Add tile
            </Button>
          )}
          {dragging && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.ghost,
                { backgroundColor: theme.colors.primaryContainer, borderColor: theme.colors.primary, transform: ghost.getTranslateTransform() },
              ]}
            >
              <Icon source={dragging.icon} size={15} color={theme.colors.onPrimaryContainer} />
              <Text style={{ color: theme.colors.onPrimaryContainer }} numberOfLines={1}>{dragging.title}</Text>
            </Animated.View>
          )}
        </View>
      </ScrollView>

      <AddTileDialog
        visible={adding}
        favorites={isFav}
        ctx={ctx}
        existing={tiles}
        onAdd={(t) => setDraft((d) => (d ? { ...d, tiles: [...d.tiles, t] } : d))}
        onDismiss={() => setAdding(false)}
      />

      <Portal>
        <Dialog visible={naming !== null} onDismiss={() => setNaming(null)}>
          <Dialog.Title>{naming === 'new' ? 'New board' : 'Rename board'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              testID="board-name-input"
              label="Name"
              value={nameInput}
              maxLength={60}
              autoFocus
              onChangeText={setNameInput}
              onSubmitEditing={submitName}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setNaming(null)}>Cancel</Button>
            <Button testID="board-name-save" disabled={!nameInput.trim()} onPress={submitName}>
              {naming === 'new' ? 'Create' : 'OK'}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Portal>
        <Dialog visible={titling !== null} onDismiss={() => setTitling(null)}>
          <Dialog.Title>Rename tile</Dialog.Title>
          <Dialog.Content>
            {titling !== null && draft?.tiles[titling.i] && (
              <>
                <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                  On this board only. Leave it empty to show “{ownTitle(draft.tiles[titling.i], ctx)}”.
                </Text>
                <TextInput
                  testID="tile-title-input"
                  label="Name on this board"
                  value={titling.value}
                  placeholder={ownTitle(draft.tiles[titling.i], ctx)}
                  maxLength={60}
                  autoFocus
                  onChangeText={(value) => setTitling({ ...titling, value })}
                  onSubmitEditing={saveTitle}
                />
              </>
            )}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setTitling(null)}>Cancel</Button>
            <Button testID="tile-title-save" onPress={saveTitle}>OK</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar visible={!!snack} onDismiss={() => setSnack('')} duration={3000}>
        {snack}
      </Snackbar>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, paddingVertical: 8 },
  title: { fontWeight: 'bold', flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  badge: { position: 'absolute', top: 4, right: 4 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 8, paddingTop: 4 },
  hint: { paddingHorizontal: 16, paddingTop: 6 },
  grid: { padding: 12, paddingBottom: 32 },
  gridInner: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1 },
  large: { minHeight: 200 },
  arrangeTile: { minHeight: 96, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', padding: 10, gap: 2 },
  arrangeHeading: { minHeight: 64 },
  arrangeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  arrangeActions: { flexDirection: 'row' },
  mini: { margin: 0 },
  nodePick: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, marginTop: 2 },
  empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 32, gap: 12 },
  emptyText: { textAlign: 'center' },
  sayIt: { marginTop: 16, paddingHorizontal: 8, textAlign: 'center' },
  add: { alignSelf: 'center', marginTop: 4 },
  // Centred a little above the finger so the finger doesn't hide it.
  ghost: {
    position: 'absolute', left: -60, top: -44, width: 140, flexDirection: 'row', alignItems: 'center', gap: 4,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 6, elevation: 6,
  },
});

export default BoardsScreen;
