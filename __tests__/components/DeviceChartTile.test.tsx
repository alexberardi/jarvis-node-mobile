import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DeviceChartTile from '../../src/components/boards/DeviceChartTile';
import { getTileData, type BoardTile, type PackageTileEntry } from '../../src/api/boardsApi';
import { lightTheme } from '../../src/theme';

jest.mock('../../src/api/boardsApi', () => ({ ...jest.requireActual('../../src/api/boardsApi'), getTileData: jest.fn() }));
// ECharts draws nothing under Jest; the chart's label is what the tile decides.
jest.mock('../../src/components/boards/ChartView', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: (p: { label: string; testID: string }) => <View testID={p.testID} accessibilityLabel={p.label} /> };
});

const now = Date.now();
const t0 = now - 20 * 60_000;
const tile: BoardTile = { type: 'chart', size: 'wide', chart: 'line', range: '24h', series: [{ device: 'd1', field: 'state' }] };
const chart = (range: string, points: [number, number | null][], since?: number) => ({
  shape: 'chart' as const, kind: 'line', unit: '°F', range: range as '24h', collecting_since: since,
  series: [{ label: 'Bedroom temperature', points }],
});
const entry = (data: object): PackageTileEntry => ({ index: 2, ref: '', state: 'ready', command: '', shape: 'chart', data } as PackageTileEntry);

let client: QueryClient;
afterEach(() => client?.clear());

const renderTile = (t: BoardTile, e: PackageTileEntry | undefined) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperProvider theme={lightTheme}>
        <DeviceChartTile tile={t} entry={e} householdId="hh" boardId="brd_1" index={2} testID="tile" />
      </PaperProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => jest.clearAllMocks());

it('draws the readings with a summary, and the larger view asks for a range without changing the board', async () => {
  (getTileData as jest.Mock).mockResolvedValue([entry(chart('7d', [[t0 - 86_400_000, 60], [t0, 70]]))]);
  const { getByTestId, getByText, getByLabelText, findByLabelText, getAllByText } = renderTile(
    tile, entry(chart('24h', [[t0, 70], [t0 + 300_000, null], [t0 + 600_000, 71.5]], t0)));
  expect(getByLabelText('Bedroom temperature, last 24 hours. Bedroom temperature: 70 to 71.5 °F, last 71.5 °F')).toBeTruthy();
  expect(getByText('Last 24 hours')).toBeTruthy();
  expect(getByText(/^Collecting since /)).toBeTruthy(); // recording began inside the range

  fireEvent.press(getByTestId('tile-open'));
  expect(getByText('Readings')).toBeTruthy();
  expect(getAllByText('70 °F')).toHaveLength(1);
  expect(getByText('No reading')).toBeTruthy();
  expect(getTileData).not.toHaveBeenCalled(); // the tile's own range is already here
  fireEvent.press(getByTestId('tile-view-range-7d'));
  expect(await findByLabelText(/last 7 days/)).toBeTruthy();
  expect(getTileData).toHaveBeenCalledWith('hh', 'brd_1', { index: 2, range: '7d' });
  fireEvent.press(getByTestId('tile-view-close'));
  await waitFor(() => expect(() => getByText('Readings')).toThrow());
});

it('names the tile by its board title, says when there is no reading yet, and asks for an update for data it does not know', () => {
  const r = renderTile({ ...tile, title: 'Nursery' }, entry({ ...chart('24h', []), series: [{ label: 'Nursery sensor', points: [] }] }));
  expect(r.getByText('Nursery')).toBeTruthy();
  expect(r.getByText(/Collecting readings/)).toBeTruthy();
  expect(r.queryByTestId('tile-chart')).toBeNull();
  r.unmount();
  const u = renderTile(tile, entry({ shape: 'chart', kind: 'heatmap', series: [] }));
  expect(u.getByText('Update Jarvis to see this chart.')).toBeTruthy();
});
