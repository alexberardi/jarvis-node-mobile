import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import DoorbellTile from '../../src/components/boards/DoorbellTile';
import type { BoardTile, PackageTileEntry } from '../../src/api/boardsApi';
import { lightTheme } from '../../src/theme';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
const mockDownload = jest.fn();
jest.mock('../../src/services/inboxMediaService', () => ({ downloadInboxMedia: (...a: unknown[]) => mockDownload(...a) }));

const entry = (data?: object, state = 'ready', error?: string): PackageTileEntry =>
  ({ index: 0, ref: 'cam', state, command: '', data, error } as PackageTileEntry);
const at = new Date(Date.now() - 45 * 60_000).toISOString();
const tile: BoardTile = { type: 'doorbell', size: 'wide', ref: 'cam' };
const renderTile = (e?: PackageTileEntry, t = tile) =>
  render(<PaperProvider theme={lightTheme}><DoorbellTile tile={t} entry={e} name="Front Door" testID="t" /></PaperProvider>);

beforeEach(() => {
  mockNavigate.mockClear();
  mockDownload.mockReset();
});

it("shows the camera's last ring with its picture and visitor, and opens the card", async () => {
  mockDownload.mockResolvedValue('file:///cache/ring.jpg');
  const { getByLabelText, getByTestId } = renderTile(entry({ shape: 'doorbell', event: {
    id: 'card 1', title: 'Someone is at the Front Door', summary: '', created_at: at, snapshot_id: 'att1', name: 'Ana' } }));
  await waitFor(() => expect(getByTestId('t-snapshot').props.source).toEqual({ uri: 'file:///cache/ring.jpg' }));
  expect(mockDownload).toHaveBeenCalledWith('/api/v0/inbox/card%201/attachments/att1', 'image/jpeg');
  fireEvent.press(getByLabelText('Front Door: Someone is at the Front Door, Ana, 45m ago'));
  expect(mockNavigate).toHaveBeenLastCalledWith('Inbox', { screen: 'InboxDetail', params: { itemId: 'card 1' } });
});

it('says when the camera has no rings yet, and shows a broken tile why', () => {
  expect(renderTile(entry({ shape: 'doorbell', event: null })).getByText('No rings or visitors yet')).toBeTruthy();
  expect(renderTile(entry(undefined, 'error', "The doorbell couldn't be read"))
    .getByLabelText("Front Door: The doorbell couldn't be read")).toBeTruthy();
  expect(mockDownload).not.toHaveBeenCalled();
});
