import apiClient from '../../src/api/apiClient';
import {
  commandLabel,
  countdownText,
  isStarred,
  layoutRows,
  listBoards,
  moveTile,
  isKnownTile,
  nextSize,
  packageSize,
  saveBoard,
  selectBoard,
  withStar,
  type BoardTile,
} from '../../src/api/boardsApi';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc.test' }));
jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const small = (ref: string): BoardTile => ({ type: 'device', size: 'small', ref });

describe('layoutRows', () => {
  it('pairs small tiles and gives every other size its own row, in stored order', () => {
    const tiles: BoardTile[] = [
      small('a'), small('b'),
      { type: 'heading', size: 'full', text: 'Upstairs' },
      small('c'),
      { type: 'camera', size: 'large', ref: 'cam' },
      small('d'), small('e'), small('f'),
    ];
    expect(layoutRows(tiles)).toEqual([[0, 1], [2], [3], [4], [5, 6], [7]]);
  });

  it('is empty for an empty board', () => {
    expect(layoutRows([])).toEqual([]);
  });
});

describe('moveTile', () => {
  const t = ['a', 'b', 'c', 'd'];
  it('puts the moved tile in the target\'s place going forward (the right-column bug)', () => {
    // Tapping a (left) then b (right) must land a on the right.
    expect(moveTile(t, 0, 1)).toEqual(['b', 'a', 'c', 'd']);
    expect(moveTile(t, 0, 3)).toEqual(['b', 'c', 'd', 'a']);
  });
  it('and going back', () => {
    expect(moveTile(t, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('leaves the list alone for a no-op or a bad index', () => {
    expect(moveTile(t, 2, 2)).toBe(t);
    expect(moveTile(t, 0, 9)).toBe(t);
  });
});

it('cycles a tile through the sizes its type allows', () => {
  expect(nextSize(small('a'))).toBe('wide');
  expect(nextSize({ type: 'device', size: 'wide', ref: 'a' })).toBe('small');
  expect(nextSize({ type: 'camera', size: 'wide', ref: 'c' })).toBe('large');
  expect(nextSize({ type: 'now_playing', size: 'wide' })).toBe('wide');
  // A package tile's sizes come from its tile-data entry; without them it keeps its size.
  expect(nextSize({ type: 'package', size: 'small', ref: 'w.now' })).toBe('small');
  expect(nextSize({ type: 'package', size: 'small', ref: 'w.now' }, ['small', 'wide'])).toBe('wide');
  expect(nextSize({ type: 'package', size: 'small', ref: 'l.items' }, ['wide', 'large'])).toBe('wide');
});

it('knows its own tile types, and leaves the size of one it does not know alone', () => {
  const future = { type: 'clock', size: 'wide', ref: 'x' } as any;
  expect(isKnownTile({ type: 'camera' })).toBe(true);
  expect(isKnownTile({ type: 'package' })).toBe(true);
  expect(isKnownTile(future)).toBe(false);
  expect(isKnownTile({ type: 'toString' } as any)).toBe(false);
  expect(nextSize(future)).toBe('wide');
});

describe('package tiles', () => {
  const pkg = (size: BoardTile['size']) => ({ type: 'package', size, ref: 'weather.forecast' }) as BoardTile;
  it('renders a package tile at a size its shape allows, else the shape default', () => {
    expect(packageSize(pkg('small'), { sizes: ['small', 'wide'] } as any)).toBe('small');
    expect(packageSize(pkg('large'), { sizes: ['wide', 'small'] } as any)).toBe('wide');
    expect(packageSize(pkg('large'), undefined)).toBe('large');
  });
  it('reads a command name and a countdown', () => {
    expect(commandLabel('get_weather')).toBe('Get weather');
    expect(commandLabel('')).toBe('This package');
    const now = Date.parse('2026-12-14T10:00:00Z');
    expect(countdownText('2026-12-14T10:11:30Z', now)).toBe('12 min left');
    expect(countdownText('2026-12-14T12:00:00Z', now)).toBe('2 h left');
    expect(countdownText('2026-12-14T11:05:00Z', now)).toBe('1 h 5 min left');
    expect(countdownText('2026-12-14T10:00:00Z', now)).toBeNull();
    expect(countdownText('garbage', now)).toBeNull();
  });
});

it('stars by appending a small tile and un-stars by removing it', () => {
  const tiles = [small('a'), { type: 'routine', size: 'small', ref: 'r1' } as BoardTile];
  const on = withStar(tiles, 'scene', 's1', true);
  expect(on[on.length - 1]).toEqual({ type: 'scene', size: 'small', ref: 's1' });
  expect(withStar(on, 'scene', 's1', true)).toHaveLength(3); // never twice
  expect(withStar(on, 'device', 'a', false)).toEqual([tiles[1], on[2]]);
  const fav = { tiles: on } as any;
  expect(isStarred(fav, 'routine', 'r1')).toBe(true);
  expect(isStarred(fav, 'device', 'r1')).toBe(false); // the type counts, not just the id
  expect(isStarred(undefined, 'device', 'a')).toBe(false);
});

describe('requests', () => {
  beforeEach(() => jest.clearAllMocks());
  it('uses the mobile household routes', async () => {
    (apiClient.get as jest.Mock).mockResolvedValue({ data: { boards: [], last_board_id: 'favorites' } });
    (apiClient.put as jest.Mock).mockResolvedValue({ data: {} });
    await listBoards('hh-1');
    expect(apiClient.get).toHaveBeenCalledWith('http://cc.test/api/v0/mobile/household/hh-1/boards');
    const body = { name: 'Favorites', visibility: 'private' as const, tiles: [small('a')] };
    await saveBoard('hh-1', 'favorites', body);
    expect(apiClient.put).toHaveBeenCalledWith('http://cc.test/api/v0/mobile/household/hh-1/boards/favorites', body);
    await selectBoard('hh-1', 'brd_1');
    expect(apiClient.put).toHaveBeenLastCalledWith('http://cc.test/api/v0/mobile/household/hh-1/board-selection', { board_id: 'brd_1' });
  });
});
