import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import BoardsScreen from '../../src/screens/Home/BoardsScreen';
import { createBoard, deleteBoard, getTileData, listBoards, saveBoard, selectBoard } from '../../src/api/boardsApi';
import { getSmartHomeConfig } from '../../src/api/smartHomeApi';
import { lightTheme } from '../../src/theme';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const mockReact = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate }),
    useFocusEffect: (cb: () => void) => mockReact.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh' } }) }));
jest.mock('../../src/api/boardsApi', () => ({
  ...jest.requireActual('../../src/api/boardsApi'),
  listBoards: jest.fn(),
  createBoard: jest.fn(),
  saveBoard: jest.fn(),
  deleteBoard: jest.fn(),
  selectBoard: jest.fn(),
  getTileData: jest.fn(),
}));
jest.mock('../../src/api/smartHomeApi', () => ({
  listDevices: jest.fn().mockResolvedValue([
    { id: 'd1', household_id: 'hh', name: 'Lamp', domain: 'light', is_controllable: true, room_id: null },
    { id: 'd2', household_id: 'hh', name: 'Fan', domain: 'switch', is_controllable: true, room_id: null },
  ]),
  listRooms: jest.fn().mockResolvedValue([]),
  getDeviceState: jest.fn().mockResolvedValue({ state: { state: 'off' } }),
  controlDevice: jest.fn(),
  getSmartHomeConfig: jest.fn().mockResolvedValue({ device_manager: 'jarvis_direct', primary_node_id: 'n1', use_external_devices: false, nodes: [] }),
}));
jest.mock('../../src/api/routineApi', () => ({ listRoutines: jest.fn().mockResolvedValue([]), runRoutineNow: jest.fn() }));
jest.mock('../../src/api/inboxApi', () => ({ getUnreadCount: jest.fn().mockResolvedValue(0) }));
jest.mock('../../src/hooks/usePlayback', () => ({
  usePlayback: () => ({ data: [] }),
  usePlaybackControl: () => ({ mutate: jest.fn() }),
}));
jest.mock('../../src/screens/Devices/DevicesScreen', () => ({ DOMAIN_ICONS: {} }));
jest.mock('../../src/components/Draggable', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../../src/components/YouAvatar', () => () => null);

const tile = (ref: string) => ({ type: 'device', size: 'small', ref });
const board = (over: Record<string, unknown>) => ({
  kind: 'custom', visibility: 'private', owner_user_id: 1, can_edit: true, tiles: [], updated_at: '', ...over,
});
const FAV = board({ id: 'favorites', kind: 'favorites', name: 'Favorites', tiles: [] });
const LIVING = board({ id: 'brd_1', name: 'Living room', tiles: [tile('d1'), tile('d2')] });

let client: QueryClient;
afterEach(() => client?.clear());

const renderScreen = (onOpenChat = jest.fn()) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperProvider theme={lightTheme}>
        <BoardsScreen visible onOpenChat={onOpenChat} />
      </PaperProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, LIVING], last_board_id: 'brd_1' });
  (selectBoard as jest.Mock).mockResolvedValue(undefined);
  (deleteBoard as jest.Mock).mockResolvedValue(undefined);
  (saveBoard as jest.Mock).mockImplementation(async (_hh, id, body) => ({ ...(id === 'favorites' ? FAV : LIVING), ...body }));
});

it('opens the last board picked, and switching boards saves the pick', async () => {
  const { findByText, getByTestId, getByText } = renderScreen();
  await findByText('Living room');
  await findByText('Lamp');
  fireEvent.press(getByTestId('board-picker'));
  fireEvent.press(await waitFor(() => getByTestId('board-option-favorites')));
  await waitFor(() => expect(selectBoard).toHaveBeenCalledWith('hh', 'favorites'));
  expect(getByText('Star devices, routines and scenes to add them here.')).toBeTruthy();
});

it('moves a tile by tapping it then its new place, and Done saves the order', async () => {
  const { findByText, getByTestId } = renderScreen();
  await findByText('Lamp');
  fireEvent.press(getByTestId('board-arrange'));
  fireEvent.press(getByTestId('arrange-tile-0'));
  fireEvent.press(getByTestId('arrange-tile-1'));
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenCalledWith('hh', 'brd_1', {
    name: 'Living room', visibility: 'private', tiles: [tile('d2'), tile('d1')],
  });
});

it('renames a tile on this board only (Q22), and an empty name brings its own back', async () => {
  const { findByText, getByTestId, getByText, queryByTestId } = renderScreen();
  await findByText('Lamp');
  fireEvent.press(getByTestId('board-arrange'));
  fireEvent.press(getByTestId('arrange-title-0'));
  expect(getByText('On this board only. Leave it empty to show “Lamp”.')).toBeTruthy();
  fireEvent.changeText(getByTestId('tile-title-input'), " Kids' lamp ");
  fireEvent.press(getByTestId('tile-title-save'));
  expect(getByText("Kids' lamp")).toBeTruthy();
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenCalledWith('hh', 'brd_1', {
    name: 'Living room', visibility: 'private', tiles: [{ ...tile('d1'), title: "Kids' lamp" }, tile('d2')],
  });
  await findByText("Kids' lamp");
  expect(queryByTestId('tile-title-input')).toBeNull();

  fireEvent.press(getByTestId('board-arrange'));
  fireEvent.press(getByTestId('arrange-title-0'));
  fireEvent.changeText(getByTestId('tile-title-input'), '   ');
  fireEvent.press(getByTestId('tile-title-save'));
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenLastCalledWith('hh', 'brd_1', {
    name: 'Living room', visibility: 'private', tiles: [{ ...tile('d1'), title: undefined }, tile('d2')],
  });
});

it('Cancel discards every change made in Arrange', async () => {
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Lamp');
  fireEvent.press(getByTestId('board-arrange'));
  fireEvent.press(getByTestId('arrange-remove-0'));
  fireEvent.press(getByTestId('arrange-visibility'));
  fireEvent.press(getByTestId('arrange-cancel'));
  expect(queryByTestId('arrange-done')).toBeNull();
  expect(saveBoard).not.toHaveBeenCalled();
  await findByText('Lamp');
});

it('a new board opens in Arrange, and Cancel removes it', async () => {
  (createBoard as jest.Mock).mockResolvedValue(board({ id: 'brd_new', name: 'Kitchen', tiles: [] }));
  const { findByText, getByTestId } = renderScreen();
  await findByText('Living room');
  fireEvent.press(getByTestId('board-picker'));
  fireEvent.press(await waitFor(() => getByTestId('board-new')));
  fireEvent.changeText(getByTestId('board-name-input'), 'Kitchen');
  await act(async () => fireEvent.press(getByTestId('board-name-save')));
  expect(createBoard).toHaveBeenCalledWith('hh', { name: 'Kitchen', visibility: 'private', tiles: [] });
  await findByText('Kitchen');
  await act(async () => fireEvent.press(getByTestId('arrange-cancel')));
  expect(deleteBoard).toHaveBeenCalledWith('hh', 'brd_new');
});

it('Favorites cannot be renamed, shared or deleted', async () => {
  (listBoards as jest.Mock).mockResolvedValue({ boards: [{ ...FAV, tiles: [tile('d1')] }], last_board_id: 'favorites' });
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Lamp');
  fireEvent.press(getByTestId('board-arrange'));
  expect(queryByTestId('arrange-rename')).toBeNull();
  expect(queryByTestId('arrange-visibility')).toBeNull();
  expect(queryByTestId('arrange-delete')).toBeNull();
  expect(queryByTestId('arrange-resize-0')).toBeNull(); // Favorites tiles are small
});

it('a board I cannot edit has no Arrange', async () => {
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, can_edit: false }], last_board_id: 'brd_1' });
  const { findByText, queryByTestId } = renderScreen();
  await findByText('Lamp');
  expect(queryByTestId('board-arrange')).toBeNull();
});

it('the robot icon opens the chat', async () => {
  const onOpenChat = jest.fn();
  const { findByText, getByTestId } = renderScreen(onOpenChat);
  await findByText('Living room');
  fireEvent.press(getByTestId('home-open-chat'));
  expect(onOpenChat).toHaveBeenCalled();
});

it('Arrange keeps a tile type it does not know as it is, without a size control', async () => {
  const pkg = { type: 'clock', size: 'wide', ref: 'x', params: { zone: 'UTC' } };
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, tiles: [tile('d1'), pkg] }], last_board_id: 'brd_1' });
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Needs a newer app');
  fireEvent.press(getByTestId('board-arrange'));
  expect(queryByTestId('arrange-resize-1')).toBeNull();
  fireEvent.press(getByTestId('arrange-tile-1'));
  fireEvent.press(getByTestId('arrange-tile-0'));
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenCalledWith('hh', 'brd_1', { name: 'Living room', visibility: 'private', tiles: [pkg, tile('d1')] });
});

it('shows a package tile from the board\'s tile data, and resizes it in Arrange through its sizes', async () => {
  const pkg = { type: 'package', size: 'large', ref: 'weather.forecast', params: { location: 'Home' } };
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, tiles: [tile('d1'), pkg] }], last_board_id: 'brd_1' });
  (getTileData as jest.Mock).mockResolvedValue([
    { index: 1, ref: 'weather.forecast', state: 'ready', command: 'weather', title: 'Weather', shape: 'value', sizes: ['small', 'wide'],
      node_id: 'n1', data: { shape: 'value', value: '18°', label: 'Light rain', icon: 'weather-rainy' } },
  ]);
  const { findByText, getByTestId } = renderScreen();
  await findByText('18°');
  expect(getTileData).toHaveBeenCalledWith('hh', 'brd_1');
  fireEvent.press(getByTestId('board-arrange'));
  await findByText('Weather');
  // Moved first: its sizes follow the tile, not its place.
  fireEvent.press(getByTestId('arrange-tile-1'));
  fireEvent.press(getByTestId('arrange-tile-0'));
  // A large value tile (its shape changed, P8) moves to the shape's first size.
  fireEvent.press(getByTestId('arrange-resize-0'));
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenCalledWith('hh', 'brd_1', {
    name: 'Living room', visibility: 'private', tiles: [{ ...pkg, size: 'small' }, tile('d1')],
  });
});

it('a package tile whose sizes are unknown has no size control in Arrange', async () => {
  const pkg = { type: 'package', size: 'wide', ref: 'mail.inbox' };
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, tiles: [tile('d1'), pkg] }], last_board_id: 'brd_1' });
  (getTileData as jest.Mock).mockResolvedValue([{ index: 1, ref: 'mail.inbox', state: 'not_installed', command: 'mail' }]);
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Lamp');
  await waitFor(() => expect(getTileData).toHaveBeenCalled());
  fireEvent.press(getByTestId('board-arrange'));
  expect(queryByTestId('arrange-resize-1')).toBeNull();
  expect(getByTestId('arrange-resize-0')).toBeTruthy();
});

it('says a board can be changed by asking, except while arranging', async () => {
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Lamp');
  expect(getByTestId('board-say-it')).toHaveTextContent(/Change it by asking:.*Add the laundry status to this board/);
  fireEvent.press(getByTestId('board-arrange'));
  expect(queryByTestId('board-say-it')).toBeNull();
});

it('picks the node a per-node tile reads in Arrange, with the default named', async () => {
  const pkg = { type: 'package', size: 'wide', ref: 'shopping_list.items' };
  (getSmartHomeConfig as jest.Mock).mockResolvedValueOnce({ device_manager: 'jarvis_direct', primary_node_id: 'n1', use_external_devices: false, nodes: [
    { node_id: 'n1', room: 'Kitchen', online: true, last_seen: null },
    { node_id: 'n2', room: 'Office', online: true, last_seen: null, node_kind: 'desktop', name: 'Work laptop' },
  ] });
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, tiles: [tile('d1'), pkg] }], last_board_id: 'brd_1' });
  (getTileData as jest.Mock).mockResolvedValue([
    { index: 1, ref: 'shopping_list.items', state: 'ready', command: 'shopping_list', title: 'Shopping list', shape: 'list', sizes: ['wide', 'large'],
      node_id: 'n1', per_node: true, node: 'n1', nodes: ['n1', 'n2'], data: { shape: 'list', rows: [{ title: 'Milk' }] } },
  ]);
  const { findByText, getByTestId, findByTestId, getByText } = renderScreen();
  await findByText('Milk');
  // Two nodes offer it: its title names the one it reads.
  expect(getByText('Shopping list · Kitchen')).toBeTruthy();
  fireEvent.press(getByTestId('board-arrange'));
  await findByTestId('arrange-node-1');
  expect(getByText('Default (Kitchen)')).toBeTruthy();
  fireEvent.press(getByTestId('arrange-node-1'));
  fireEvent.press(await findByTestId('node-option-1-n2'));
  expect(getByText('Work laptop')).toBeTruthy();
  await act(async () => fireEvent.press(getByTestId('arrange-done')));
  expect(saveBoard).toHaveBeenCalledWith('hh', 'brd_1', { name: 'Living room', visibility: 'private', tiles: [tile('d1'), { ...pkg, node: 'n2' }] });
});

it('offers no node choice when one node offers the tile', async () => {
  const pkg = { type: 'package', size: 'wide', ref: 'shopping_list.items' };
  (getSmartHomeConfig as jest.Mock).mockResolvedValueOnce({ device_manager: 'jarvis_direct', primary_node_id: 'n1', use_external_devices: false,
    nodes: [{ node_id: 'n1', room: 'Kitchen', online: true, last_seen: null }] });
  (listBoards as jest.Mock).mockResolvedValue({ boards: [FAV, { ...LIVING, tiles: [tile('d1'), pkg] }], last_board_id: 'brd_1' });
  (getTileData as jest.Mock).mockResolvedValue([
    { index: 1, ref: 'shopping_list.items', state: 'ready', command: 'shopping_list', title: 'Shopping list', shape: 'list', sizes: ['wide', 'large'],
      per_node: true, node: 'n1', nodes: ['n1'], data: { shape: 'list', rows: [{ title: 'Milk' }] } },
  ]);
  const { findByText, getByTestId, queryByTestId } = renderScreen();
  await findByText('Milk');
  fireEvent.press(getByTestId('board-arrange'));
  expect(queryByTestId('arrange-node-1')).toBeNull();
});

it('asks for no tile data when the board has no package tile', async () => {
  const { findByText } = renderScreen();
  await findByText('Lamp');
  expect(getTileData).not.toHaveBeenCalled();
});
