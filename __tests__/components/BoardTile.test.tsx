import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import BoardTile, { tapAction, tileTitle, type TileContext } from '../../src/components/boards/BoardTile';
import { controlDevice, getDeviceState } from '../../src/api/smartHomeApi';
import { runRoutineNow } from '../../src/api/routineApi';
import { lightTheme } from '../../src/theme';

jest.mock('../../src/api/smartHomeApi', () => ({ controlDevice: jest.fn(), getDeviceState: jest.fn() }));
jest.mock('../../src/api/routineApi', () => ({ runRoutineNow: jest.fn() }));
jest.mock('../../src/hooks/usePlayback', () => ({
  usePlayback: () => ({ data: [] }),
  usePlaybackControl: () => ({ mutate: jest.fn() }),
}));
jest.mock('../../src/screens/Devices/DevicesScreen', () => ({ DOMAIN_ICONS: {} }));

const st = (s: Record<string, unknown> | null) => ({ entity_id: 'x', domain: 'x', state: s, ui_hints: null, error: null }) as any;
const dev = (domain: string, over: Record<string, unknown> = {}) =>
  ({ id: `d-${domain}`, household_id: 'hh', name: domain, domain, is_controllable: true, supported_actions: null, room_id: null, ...over }) as any;

describe('tapAction (Q4)', () => {
  it('toggles lights, switches and fans', () => {
    expect(tapAction(dev('light'), st({ state: 'on' }))).toEqual({ kind: 'control', action: 'turn_off' });
    expect(tapAction(dev('switch'), st({ state: 'off' }))).toEqual({ kind: 'control', action: 'turn_on' });
    expect(tapAction(dev('fan'), st({ state: 'off' }))).toEqual({ kind: 'control', action: 'turn_on' });
  });
  it('opens or closes a cover', () => {
    expect(tapAction(dev('cover'), st({ state: 'open' }))).toEqual({ kind: 'control', action: 'close_cover' });
    expect(tapAction(dev('cover'), st({ state: 'closed' }))).toEqual({ kind: 'control', action: 'open_cover' });
  });
  it('never unlocks a lock, and opens the panel for climate', () => {
    expect(tapAction(dev('lock'), st({ state: 'locked' }))).toEqual({ kind: 'panel' });
    expect(tapAction(dev('lock'), st({ is_locked: false }))).toEqual({ kind: 'panel' });
    expect(tapAction(dev('climate'), st({ mode: 'heat' }))).toEqual({ kind: 'panel' });
  });
  it('activates a scene and opens a camera', () => {
    expect(tapAction(dev('scene'), undefined)).toEqual({ kind: 'control', action: 'turn_on' });
    expect(tapAction(dev('camera'), undefined)).toEqual({ kind: 'camera' });
  });
  it('opens the panel when the state is unknown, rather than guessing', () => {
    expect(tapAction(dev('light'), st(null))).toEqual({ kind: 'panel' });
    expect(tapAction(dev('cover'), undefined)).toEqual({ kind: 'panel' });
  });
});

let client: QueryClient;
afterEach(() => client?.clear());

const renderTile = (tile: any, over: Partial<TileContext> = {}) => {
  const ctx: TileContext = {
    householdId: 'hh', live: false, devices: new Map(), routines: new Map(), rooms: new Map(), loaded: true,
    notify: jest.fn(), openDevice: jest.fn(), openCamera: jest.fn(), openNowPlaying: jest.fn(), ...over,
  };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <PaperProvider theme={lightTheme}>
        <BoardTile tile={tile} ctx={ctx} testID="t" onRemove={over.notify ? undefined : jest.fn()} />
      </PaperProvider>
    </QueryClientProvider>,
  );
  return { ...utils, ctx };
};

describe('BoardTile', () => {
  beforeEach(() => jest.clearAllMocks());

  it('turns a light off with a tap and opens its controls with a long press', async () => {
    const lamp = dev('light', { id: 'd1', name: 'Lamp' });
    (getDeviceState as jest.Mock).mockResolvedValue(st({ state: 'on', brightness: 40 }));
    (controlDevice as jest.Mock).mockResolvedValue({ success: true });
    const { getByTestId, findByText, ctx } = renderTile({ type: 'device', size: 'small', ref: 'd1' }, { devices: new Map([['d1', lamp]]) });
    await findByText('On · 40%');
    fireEvent.press(getByTestId('t'));
    await waitFor(() => expect(controlDevice).toHaveBeenCalledWith('hh', 'd1', 'turn_off'));
    fireEvent(getByTestId('t'), 'longPress');
    expect(ctx.openDevice).toHaveBeenCalledWith(lamp);
  });

  it('opens a lock\'s panel on tap and sends nothing', async () => {
    const lock = dev('lock', { id: 'l1', name: 'Front door' });
    (getDeviceState as jest.Mock).mockResolvedValue(st({ is_locked: true }));
    const { getByTestId, findByText, ctx } = renderTile({ type: 'device', size: 'small', ref: 'l1' }, { devices: new Map([['l1', lock]]) });
    await findByText('Locked');
    fireEvent.press(getByTestId('t'));
    expect(ctx.openDevice).toHaveBeenCalledWith(lock);
    expect(controlDevice).not.toHaveBeenCalled();
  });

  it('runs a routine on tap', async () => {
    (runRoutineNow as jest.Mock).mockResolvedValue({ status: 'success', success: true });
    const { getByTestId, ctx } = renderTile(
      { type: 'routine', size: 'small', ref: 'r1' },
      { routines: new Map([['r1', { id: 'r1', name: 'Good night' } as any]]) },
    );
    fireEvent.press(getByTestId('t'));
    await waitFor(() => expect(ctx.notify).toHaveBeenCalledWith('Good night ran'));
    expect(runRoutineNow).toHaveBeenCalledWith('hh', 'r1');
  });

  it('shows Removed for a tile whose device is gone', () => {
    const { getByText } = renderTile({ type: 'device', size: 'small', ref: 'gone' });
    expect(getByText('Removed')).toBeTruthy();
  });

  it('shows a tile type it does not know as "Needs a newer app", with no delete', () => {
    const onRemove = jest.fn();
    client = new QueryClient();
    const ctx: TileContext = {
      householdId: 'hh', live: false, devices: new Map(), routines: new Map(), rooms: new Map(), loaded: true,
      notify: jest.fn(), openDevice: jest.fn(), openCamera: jest.fn(), openNowPlaying: jest.fn(),
    };
    const tile = { type: 'package', size: 'wide', ref: 'weather.forecast', params: { location: 'Home' } } as any;
    const { getByText, getByTestId, queryByText } = render(
      <QueryClientProvider client={client}>
        <PaperProvider theme={lightTheme}>
          <BoardTile tile={tile} ctx={ctx} testID="t" onRemove={onRemove} />
        </PaperProvider>
      </QueryClientProvider>,
    );
    expect(getByText('Needs a newer app')).toBeTruthy();
    expect(queryByText('Removed')).toBeNull();
    fireEvent.press(getByTestId('t'));
    expect(onRemove).not.toHaveBeenCalled();
    expect(tileTitle(tile, ctx)).toBe('Needs a newer app');
  });

  it('shows a heading as text', () => {
    const { getByText } = renderTile({ type: 'heading', size: 'full', text: 'Upstairs' });
    expect(getByText('Upstairs')).toBeTruthy();
  });
});
