import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import InboxTile from '../../src/components/boards/InboxTile';
import type { BoardTile, PackageTileEntry } from '../../src/api/boardsApi';
import { lightTheme } from '../../src/theme';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

const entry = (data?: object, state = 'ready', error?: string): PackageTileEntry =>
  ({ index: 0, ref: 'inbox', state, command: '', data, error } as PackageTileEntry);
const at = new Date(Date.now() - 20 * 60_000).toISOString();
const renderTile = (tile: BoardTile, e?: PackageTileEntry) =>
  render(<PaperProvider theme={lightTheme}><InboxTile tile={tile} entry={e} testID="t" /></PaperProvider>);

beforeEach(() => mockNavigate.mockClear());

it("lists the viewer's unread items, each opening its own screen", () => {
  const { getByTestId, getByLabelText, getByText } = renderTile({ type: 'inbox', size: 'wide' }, entry({
    shape: 'inbox', total: 5, items: [
      { id: 'a1', title: 'Garage door open', created_at: at, category: 'alert', high: true },
      { id: 'a2', title: 'Restock the pantry', created_at: at, category: 'interactive_list' },
    ],
  }));
  expect(getByLabelText('Inbox, 5 unread')).toBeTruthy();
  expect(getByLabelText('High priority: Garage door open, 20m ago')).toBeTruthy();
  fireEvent.press(getByTestId('t-item-1'));
  expect(mockNavigate).toHaveBeenLastCalledWith('Inbox', { screen: 'InteractiveList', params: { itemId: 'a2' } });
  fireEvent.press(getByTestId('t-item-0'));
  expect(mockNavigate).toHaveBeenLastCalledWith('Inbox', { screen: 'InboxDetail', params: { itemId: 'a1' } });
  fireEvent.press(getByText('and 3 more'));
  expect(mockNavigate).toHaveBeenLastCalledWith('Inbox', { screen: 'InboxList' });
});

it('says when there are no alerts, and shows a broken tile why', () => {
  expect(renderTile({ type: 'inbox', size: 'wide', priority: 'high' }, entry({ shape: 'inbox', total: 0, items: [] }))
    .getByText('No alerts')).toBeTruthy();
  expect(renderTile({ type: 'inbox', size: 'wide', title: 'Mail' }, entry(undefined, 'error', "The inbox couldn't be read"))
    .getByLabelText('Mail: not available')).toBeTruthy();
});
