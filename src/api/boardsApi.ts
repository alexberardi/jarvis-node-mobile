/**
 * Boards: the Home screen's pages of tiles (jarvis-server docs/BOARDS.md).
 *
 * Talks to CC's `/api/v0/mobile/household/{id}/boards` endpoints. A board is an ordered list of
 * sized tiles with no positions; the phone flows it into 2 columns. Favorites is addressed by the
 * id "favorites" and is created on the server by its first save.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';
import type { InteractiveElement } from './commandCenterApi';
import { parseServerTimestamp } from '../utils/serverTime';

export type TileType = 'device' | 'routine' | 'scene' | 'room' | 'camera' | 'now_playing' | 'heading' | 'package' | 'chart' | 'inbox' | 'doorbell';
export type TileSize = 'small' | 'wide' | 'large' | 'full';

export interface BoardTile {
  type: TileType;
  size: TileSize;
  /** Device, routine or room id; absent for headings and now playing. */
  ref?: string;
  /** Heading text. */
  text?: string;
  /** A package tile's settings (jarvis-server docs/PACKAGE-TILES.md P7); its ref is "<command>.<tile id>". */
  params?: Record<string, unknown>;
  /** The node a per-node package tile reads (a built-in's, B2); absent: the default node. */
  node?: string;
  /** The tile's name on this board (jarvis-server docs/BOARDS.md Q22); absent: its own. Never on headings or now playing. */
  title?: string;
  /** A device chart (jarvis-server docs/CHART-TILES.md step 3): its kind, range and device fields. */
  chart?: 'line';
  range?: ChartRange;
  series?: { device: string; field: string }[];
  /** An inbox tile (jarvis-server docs/BOARDS.md Q23, Q24): "high" shows only the urgent items. */
  priority?: 'high';
}

/** A device chart's spans (C6). */
export type ChartRange = '6h' | '24h' | '7d' | '30d';
export const CHART_RANGES: { value: ChartRange; label: string; long: string }[] = [
  { value: '6h', label: '6 h', long: 'Last 6 hours' },
  { value: '24h', label: '24 h', long: 'Last 24 hours' },
  { value: '7d', label: '7 d', long: 'Last 7 days' },
  { value: '30d', label: '30 d', long: 'Last 30 days' },
];

export interface Board {
  id: string;
  kind: 'favorites' | 'custom';
  name: string;
  visibility: 'private' | 'household';
  owner_user_id: number;
  can_edit: boolean;
  tiles: BoardTile[];
  updated_at: string;
}

export interface BoardList {
  boards: Board[];
  last_board_id: string;
}

export interface BoardWrite {
  name: string;
  visibility: Board['visibility'];
  tiles: BoardTile[];
}

export const FAVORITES_ID = 'favorites';

/** The sizes each tile type may take, first one the default; mirrors the server's boardTileSizes. */
export const TILE_SIZES: Record<TileType, TileSize[]> = {
  device: ['small', 'wide'],
  routine: ['small', 'wide'],
  scene: ['small', 'wide'],
  room: ['small', 'wide'],
  camera: ['wide', 'large'],
  now_playing: ['wide'],
  heading: ['full'],
  chart: ['wide', 'large'],
  inbox: ['wide', 'large'],
  doorbell: ['wide', 'large'],
  // A package tile's sizes are its shape's, which the server sends with its data (PackageTileEntry.sizes).
  package: ['wide', 'small', 'large'],
};

/** A package tile's data, in the shape core owns (P3); `notice` replaces the shape's fields. */
export interface PackageTileData {
  shape: 'value' | 'list' | 'status' | 'chart' | 'inbox' | 'doorbell';
  /** Buttons work like a notification's (P1). */
  buttons?: InteractiveElement[];
  notice?: string;
  /** A MaterialCommunityIcons name. */
  icon?: string;
  // value
  value?: string;
  label?: string;
  detail?: string;
  // list
  /** A row's buttons (B3): at most 2, run like the tile's. */
  rows?: { title: string; subtitle?: string; icon?: string; buttons?: InteractiveElement[] }[];
  more?: number;
  empty?: string;
  // status
  title?: string;
  status?: string;
  progress?: number;
  ends_at?: string;
  // chart (jarvis-server docs/CHART-TILES.md): ChartData's fields
  kind?: string;
  unit?: string;
  series?: { label: string; points: [number, number | null][] }[];
  // a device chart's (jarvis-server docs/CHART-TILES.md step 3)
  range?: ChartRange;
  /** The first reading, epoch ms; absent before any. */
  collecting_since?: number;
  // an inbox tile's (BOARDS.md Q23): the viewer's newest unread items, and how many in all
  items?: InboxTileItem[];
  total?: number;
  // a doorbell tile's (BOARDS.md Q25): the camera's last ring or visit, null before any
  event?: DoorbellTileEvent | null;
}

export interface DoorbellTileEvent {
  /** The inbox card's id: tapping opens it. */
  id: string;
  title: string;
  summary: string;
  created_at: string;
  /** The card's picture, an inbox attachment of the card. */
  snapshot_id?: string;
  /** The member or guest recognised at the camera then. */
  name?: string;
}

export interface InboxTileItem {
  id: string;
  title: string;
  created_at: string;
  /** Picks the screen that opens it (inboxRouteForCategory). */
  category: string;
  high?: boolean;
}

export type PackageTileState = 'ready' | 'loading' | 'offline' | 'not_installed' | 'error';

/** One package tile's state on a board, from GET …/boards/{id}/tile-data (P5, P8). */
export interface PackageTileEntry {
  index: number;
  ref: string;
  state: PackageTileState;
  command: string;
  title?: string;
  shape?: PackageTileData['shape'];
  sizes?: TileSize[];
  data?: PackageTileData;
  /** When the data was fetched. */
  as_of?: string;
  /** The node the data came from; a button's callback runs there. */
  node_id?: string;
  /** Offline: the node it last came from. */
  node_name?: string | null;
  /** The command is risky (is_risky): ask before running its buttons (P1). */
  risky?: boolean;
  /** The data is one node's own (a built-in's list, timers): it reads only `node`. */
  per_node?: boolean;
  /** A per-node tile's node: the stored one, else the default jarvisd picked. */
  node?: string;
  /** A per-node tile's choices: the household's active nodes that offer it. */
  nodes?: string[];
  error?: string;
}

const base = (householdId: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${householdId}`;

export const listBoards = async (householdId: string): Promise<BoardList> =>
  (await apiClient.get<BoardList>(`${base(householdId)}/boards`)).data;

export const createBoard = async (householdId: string, body: BoardWrite): Promise<Board> =>
  (await apiClient.post<Board>(`${base(householdId)}/boards`, body)).data;

export const saveBoard = async (householdId: string, id: string, body: BoardWrite): Promise<Board> =>
  (await apiClient.put<Board>(`${base(householdId)}/boards/${encodeURIComponent(id)}`, body)).data;

export const deleteBoard = async (householdId: string, id: string): Promise<void> => {
  await apiClient.delete(`${base(householdId)}/boards/${encodeURIComponent(id)}`);
};

/** only: one device chart over another range (the larger view's chips); the saved board is unchanged. */
export const getTileData = async (householdId: string, boardId: string, only?: { index: number; range: ChartRange }): Promise<PackageTileEntry[]> =>
  (await apiClient.get<{ tiles: PackageTileEntry[] }>(`${base(householdId)}/boards/${encodeURIComponent(boardId)}/tile-data`,
    only ? { params: { index: only.index, range: only.range } } : undefined)).data.tiles;

export const tileDataKey = (householdId: string, boardId: string) => ['boards', householdId, boardId, 'tile-data'];

export const selectBoard = async (householdId: string, id: string): Promise<void> => {
  await apiClient.put(`${base(householdId)}/board-selection`, { board_id: id });
};

// ── Pure helpers (tested) ─────────────────────────────────────────────────────

export const tileKey = (t: BoardTile, i: number) => `${i}:${t.type}:${t.ref ?? t.text ?? ''}`;

/**
 * Flows tiles into 2-column rows: two small tiles share a row; every other size takes the full
 * width (large is also twice as tall). A small tile left alone keeps its half and leaves a gap,
 * so the order on screen is always the stored order.
 */
export function layoutRows(tiles: BoardTile[]): number[][] {
  const rows: number[][] = [];
  let open: number[] | null = null;
  tiles.forEach((t, i) => {
    if (t.size === 'small') {
      if (open) {
        open.push(i);
        open = null;
      } else {
        open = [i];
        rows.push(open);
      }
    } else {
      open = null;
      rows.push([i]);
    }
  });
  return rows;
}

/** Moves tile `from` into tile `to`'s place, whichever direction it goes (Q8d). */
export function moveTile<T>(tiles: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= tiles.length || to >= tiles.length) return tiles;
  const next = tiles.slice();
  const [t] = next.splice(from, 1);
  next.splice(to, 0, t);
  return next;
}

/**
 * Whether this app knows how to draw a tile's type. A newer server can send others (package
 * tiles, docs/PACKAGE-TILES.md P7 in jarvis-server): those render as "Needs a newer app".
 */
export const isKnownTile = (t: Pick<BoardTile, 'type'>): boolean =>
  Object.prototype.hasOwnProperty.call(TILE_SIZES, t.type);

/** The next size a tile can take, cycling; a package tile's sizes come from its tile-data entry,
 * and without them it keeps its size. A size its sizes don't allow moves to the first. */
export const nextSize = (t: BoardTile, packageSizes?: TileSize[]): TileSize => {
  const sizes = t.type === 'package' ? (packageSizes ?? []) : (TILE_SIZES[t.type] ?? []);
  if (sizes.length < 2) return t.size;
  return sizes[(sizes.indexOf(t.size) + 1) % sizes.length];
};

export type StarType = 'device' | 'routine' | 'scene';

export const isStarred = (fav: Board | undefined, type: StarType, ref: string) =>
  !!fav?.tiles.some((t) => t.type === type && t.ref === ref);

/** Starring appends a small tile to Favorites; un-starring removes it. */
export const withStar = (tiles: BoardTile[], type: StarType, ref: string, on: boolean): BoardTile[] => {
  const rest = tiles.filter((t) => !(t.type === type && t.ref === ref));
  return on ? [...rest, { type, size: 'small', ref }] : rest;
};

/** A command's name as people read it: "get_weather" is "Get weather". */
export function commandLabel(command: string): string {
  const s = command.replace(/[_-]+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'This package';
}

/** A countdown's text ("12 min left"); null once it has reached zero. */
export function countdownText(endsAt: string, now: number): string | null {
  const end = parseServerTimestamp(endsAt);
  if (end === null || end <= now) return null;
  const ms = end - now;
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return `${min} min left`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min left` : `${h} h left`;
}

/**
 * The size a package tile renders at: its stored size, or its shape's default when the shape no
 * longer allows it (P8; the stored board is left alone, so a downgrade puts it back).
 */
export function packageSize(tile: BoardTile, entry: PackageTileEntry | undefined): TileSize {
  const sizes = entry?.sizes;
  return sizes?.length && !sizes.includes(tile.size) ? sizes[0] : tile.size;
}
