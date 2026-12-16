import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { PaperProvider } from 'react-native-paper';

import PackageTile from '../../src/components/boards/PackageTile';
import { sendInteractiveCallback } from '../../src/api/commandCenterApi';
import { awaitOutcome } from '../../src/components/InteractiveElementsSection';
import type { PackageTileEntry } from '../../src/api/boardsApi';
import { lightTheme } from '../../src/theme';

jest.mock('../../src/api/commandCenterApi', () => ({ sendInteractiveCallback: jest.fn() }));
jest.mock('../../src/components/InteractiveElementsSection', () => ({ awaitOutcome: jest.fn() }));
// ECharts draws nothing under Jest; the tile's label and size are what PackageTile decides.
jest.mock('../../src/components/boards/ChartView', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: (p: { label: string; testID: string; height: number }) => (
    <View testID={p.testID} accessibilityLabel={p.label} style={{ height: p.height }} />
  ) };
});

const tile = { type: 'package', size: 'wide', ref: 'shopping.list' } as const;
const entry = (over: Partial<PackageTileEntry>): PackageTileEntry => ({
  index: 0, ref: 'shopping.list', state: 'ready', command: 'shopping_list', title: 'Shopping', node_id: 'n1', ...over,
});

const renderTile = (e: PackageTileEntry | undefined, notify = jest.fn(), refresh = jest.fn()) =>
  render(
    <PaperProvider theme={lightTheme}>
      <PackageTile tile={tile} size="wide" entry={e} testID="t" notify={notify} refresh={refresh} />
    </PaperProvider>,
  );

beforeEach(() => jest.clearAllMocks());

it('draws a list with its rows and the count left over', () => {
  const { getByText } = renderTile(entry({ data: { shape: 'list', rows: [{ title: 'Milk', subtitle: '2' }, { title: 'Eggs' }], more: 3 } }));
  expect(getByText('Shopping')).toBeTruthy();
  expect(getByText('Milk')).toBeTruthy();
  expect(getByText('Eggs')).toBeTruthy();
  expect(getByText('and 3 more')).toBeTruthy();
});

it("draws a renamed value tile's name above its value (Q22), and none when not renamed", () => {
  const value = entry({ data: { shape: 'value', value: '41°', label: 'Cloudy' } });
  const renamed = render(
    <PaperProvider theme={lightTheme}>
      <PackageTile tile={{ ...tile, title: "Mom's house" }} size="small" entry={value} testID="t" notify={jest.fn()} refresh={jest.fn()} />
    </PaperProvider>,
  );
  expect(renamed.getByText("Mom's house")).toBeTruthy();
  expect(renamed.getByText('41°')).toBeTruthy();
  const plain = renderTile(value);
  expect(plain.getByText('41°')).toBeTruthy();
  expect(plain.queryByText('Shopping')).toBeNull();
});

it('draws a value, a status with its countdown, and a notice', () => {
  const ends = new Date(Date.now() + 12 * 60_000 - 1000).toISOString();
  expect(renderTile(entry({ data: { shape: 'value', value: '18°', label: 'Light rain' } })).getByText('18°')).toBeTruthy();
  expect(renderTile(entry({ data: { shape: 'status', title: 'Dryer', status: 'Drying', ends_at: ends } })).getByText(/Drying · 12 min left/)).toBeTruthy();
  expect(renderTile(entry({ data: { shape: 'list', notice: 'Connect your account' } })).getByText('Connect your account')).toBeTruthy();
});

it('shows not installed and a broken tile without offering to delete them (P8)', () => {
  const a = renderTile(entry({ state: 'not_installed', title: undefined }));
  expect(a.getByText('Shopping list')).toBeTruthy();
  expect(a.getByText('Not installed')).toBeTruthy();
  const b = renderTile(entry({ state: 'error', error: 'bad shape' }));
  expect(b.getByText("This tile isn't working")).toBeTruthy();
  expect(b.getByText('bad shape')).toBeTruthy();
  expect(b.queryByText(/delete/i)).toBeNull();
});

it('offline keeps the last data with its buttons off, or says the node is offline', () => {
  const button = { id: 'b1', label: 'Clear', command: 'shopping_list', callback: 'clear', data: {} };
  const a = renderTile(entry({ state: 'offline', node_name: 'Kitchen', as_of: '2026-12-14T10:00:00Z',
    data: { shape: 'value', value: '3', label: 'items', buttons: [button] } }));
  expect(a.getByText('3')).toBeTruthy();
  expect(a.getByText(/Kitchen is offline/)).toBeTruthy();
  expect(a.getByTestId('t-button-b1')).toBeDisabled();
  const b = renderTile(entry({ state: 'offline', node_name: 'Kitchen' }));
  expect(b.getByText('Not available: Kitchen is offline')).toBeTruthy();
});

it('a button runs its callback on the tile\'s node, reports a failure and asks for new data', async () => {
  jest.useFakeTimers();
  (sendInteractiveCallback as jest.Mock).mockResolvedValue({ id: 'job1' });
  (awaitOutcome as jest.Mock).mockResolvedValue({ failed: true, message: 'List is locked' });
  const notify = jest.fn();
  const refresh = jest.fn();
  const button = { id: 'b1', label: 'Clear', command: 'shopping_list', callback: 'clear', data: { all: true } };
  const { getByTestId } = renderTile(entry({ data: { shape: 'value', value: '3', label: 'items', buttons: [button] } }), notify, refresh);
  await act(async () => fireEvent.press(getByTestId('t-button-b1')));
  expect(sendInteractiveCallback).toHaveBeenCalledWith({
    command_name: 'shopping_list', callback_name: 'clear', data: { all: true }, target_node_id: 'n1', navigation_type: 'stack',
  });
  await waitFor(() => expect(notify).toHaveBeenCalledWith('List is locked'));
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => jest.advanceTimersByTime(2000));
  expect(refresh).toHaveBeenCalledTimes(2);
  jest.useRealTimers();
});

it("a row's button runs its callback and takes the row off at once (B3)", async () => {
  jest.useFakeTimers();
  (sendInteractiveCallback as jest.Mock).mockResolvedValue({ id: 'job1' });
  (awaitOutcome as jest.Mock).mockResolvedValue({ failed: false, message: '' });
  const bought = (item: string) => ({ id: 'bought', label: 'Bought', command: 'shopping_list', callback: 'check_off', data: { item } });
  const { getByTestId, getByLabelText, queryByText, getByText } = renderTile(entry({ data: { shape: 'list', rows: [
    { title: 'Milk', buttons: [bought('milk')] }, { title: 'Eggs', buttons: [bought('eggs')] },
  ] } }));
  expect(getByLabelText('Bought, Eggs')).toBeTruthy();
  await act(async () => fireEvent.press(getByTestId('t-row-0-button-bought')));
  expect(sendInteractiveCallback).toHaveBeenCalledWith({
    command_name: 'shopping_list', callback_name: 'check_off', data: { item: 'milk' }, target_node_id: 'n1', navigation_type: 'stack',
  });
  await waitFor(() => expect(queryByText('Milk')).toBeNull());
  expect(getByText('Eggs')).toBeTruthy();
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

it("a risky command's button asks first; Cancel sends nothing (P1)", async () => {
  jest.useFakeTimers();
  (sendInteractiveCallback as jest.Mock).mockResolvedValue({ id: 'job1' });
  (awaitOutcome as jest.Mock).mockResolvedValue({ failed: false, message: '' });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const unlock = { id: 'unlock', label: 'Unlock', command: 'shopping_list', callback: 'unlock', data: { door: 'back' } };
  const { getByTestId } = renderTile(entry({ risky: true, data: { shape: 'list', rows: [{ title: 'Back door', buttons: [unlock] }] } }));
  fireEvent.press(getByTestId('t-row-0-button-unlock'));
  expect(alert).toHaveBeenCalledWith('Unlock: Back door?', 'Shopping list asks before it acts.', expect.any(Array));
  const [cancel, ok] = alert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => void }[];
  expect(cancel).toMatchObject({ text: 'Cancel', style: 'cancel' });
  expect(sendInteractiveCallback).not.toHaveBeenCalled();
  expect(ok.text).toBe('Unlock');
  await act(async () => ok.onPress?.());
  expect(sendInteractiveCallback).toHaveBeenCalledWith({
    command_name: 'shopping_list', callback_name: 'unlock', data: { door: 'back' }, target_node_id: 'n1', navigation_type: 'stack',
  });
  act(() => jest.runOnlyPendingTimers());
  alert.mockRestore();
  jest.useRealTimers();
});

it("a row's button that fails keeps the row and says why", async () => {
  jest.useFakeTimers();
  (sendInteractiveCallback as jest.Mock).mockResolvedValue({ id: 'job1' });
  (awaitOutcome as jest.Mock).mockResolvedValue({ failed: true, message: 'Node busy' });
  const notify = jest.fn();
  const { getByTestId, getByText } = renderTile(entry({ data: { shape: 'list', rows: [
    { title: 'Milk', buttons: [{ id: 'bought', label: 'Bought', command: 'shopping_list', callback: 'check_off', data: { item: 'milk' } }] },
  ] } }), notify);
  await act(async () => fireEvent.press(getByTestId('t-row-0-button-bought')));
  await waitFor(() => expect(notify).toHaveBeenCalledWith('Node busy'));
  expect(getByText('Milk')).toBeTruthy();
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

it('a loading tile with no data yet is a placeholder', () => {
  expect(renderTile(entry({ state: 'loading' })).getByLabelText('Shopping: loading')).toBeTruthy();
  expect(renderTile(undefined).getByLabelText('shopping.list: loading')).toBeTruthy();
});

it('draws a chart with its summary, and asks for an update for a shape it does not know', () => {
  const t0 = Date.UTC(2026, 11, 15, 12);
  const chart = renderTile(entry({ title: 'Hourly forecast', data: { shape: 'chart', kind: 'line', unit: '°F',
    series: [{ label: 'Temperature', points: [[t0, 40], [t0 + 3_600_000, null], [t0 + 7_200_000, 44.5]] }] } }));
  expect(chart.getByText('Hourly forecast')).toBeTruthy();
  expect(chart.getByTestId('t-chart').props.accessibilityLabel).toBe('Hourly forecast. Temperature: 40 to 44.5 °F, last 44.5 °F');
  const odd = renderTile(entry({ data: { shape: 'chart', kind: 'heatmap', unit: '', series: [{ label: 'Rain', points: [] }] } }));
  expect(odd.getByText('Update the app to see this tile.')).toBeTruthy();
  const gauge = renderTile(entry({ data: { shape: 'gauge' as never } }));
  expect(gauge.getByText('Update the app to see this tile.')).toBeTruthy();
});
