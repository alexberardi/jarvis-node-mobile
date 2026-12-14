/**
 * Boards: the Home screen's pages of tiles (jarvis-server docs/BOARDS.md).
 *
 * Talks to CC's `/api/v0/mobile/household/{id}/boards` endpoints. A board is an ordered list of
 * sized tiles with no positions; the phone flows it into 2 columns. Favorites is addressed by the
 * id "favorites" and is created on the server by its first save.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

export type TileType = 'device' | 'routine' | 'scene' | 'room' | 'camera' | 'now_playing' | 'heading';
export type TileSize = 'small' | 'wide' | 'large' | 'full';

export interface BoardTile {
  type: TileType;
  size: TileSize;
  /** Device, routine or room id; absent for headings and now playing. */
  ref?: string;
  /** Heading text. */
  text?: string;
}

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
};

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

/** The next size a tile can take, cycling. */
/**
 * Whether this app knows how to draw a tile's type. A newer server can send others (package
 * tiles, docs/PACKAGE-TILES.md P7 in jarvis-server): those render as "Needs a newer app".
 */
export const isKnownTile = (t: Pick<BoardTile, 'type'>): boolean =>
  Object.prototype.hasOwnProperty.call(TILE_SIZES, t.type);

export const nextSize = (t: BoardTile): TileSize => {
  const sizes = TILE_SIZES[t.type];
  if (!sizes) return t.size;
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
