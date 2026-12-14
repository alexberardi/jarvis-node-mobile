import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';

import { PaperWrapper } from '../testUtils';
import ChatHistoryCard from '../../src/components/ChatHistoryCard';

const mockGet = jest.fn();
const mockClear = jest.fn();
const mockSet = jest.fn();
jest.mock('../../src/api/threadApi', () => ({
  getThread: (...a: unknown[]) => mockGet(...a),
  clearThread: (...a: unknown[]) => mockClear(...a),
  setThreadRetention: (...a: unknown[]) => mockSet(...a),
}));

const renderCard = () =>
  render(
    <PaperWrapper>
      <ChatHistoryCard householdId="hh1" />
    </PaperWrapper>,
  );

const selected = (el: { props: { accessibilityState?: { selected?: boolean } } }) => el.props.accessibilityState?.selected;

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue({ messages: [], retention_days: 90 });
});

it('shows how long the history is kept and changes it', async () => {
  const s = renderCard();
  await waitFor(() => expect(selected(s.getByTestId('chat-history-keep-90'))).toBe(true));
  expect(mockGet).toHaveBeenCalledWith('hh1', undefined, 1);
  mockSet.mockResolvedValue(30);
  fireEvent.press(s.getByTestId('chat-history-keep-30'));
  await waitFor(() => expect(selected(s.getByTestId('chat-history-keep-30'))).toBe(true));
  expect(mockSet).toHaveBeenCalledWith('hh1', 30);
});

it('keeps a value set elsewhere as a choice', async () => {
  mockGet.mockResolvedValue({ messages: [], retention_days: 45 });
  const s = renderCard();
  await waitFor(() => expect(selected(s.getByTestId('chat-history-keep-45'))).toBe(true));
  expect(s.getByText('45 days')).toBeTruthy();
});

it('says so and keeps the old value when the change fails', async () => {
  const s = renderCard();
  await waitFor(() => expect(selected(s.getByTestId('chat-history-keep-90'))).toBe(true));
  mockSet.mockRejectedValue(new Error('boom'));
  fireEvent.press(s.getByTestId('chat-history-keep-7'));
  await s.findByText("Couldn't change it. Try again.");
  expect(selected(s.getByTestId('chat-history-keep-90'))).toBe(true);
});

it('asks before clearing, then clears', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockClear.mockResolvedValue(undefined);
  const s = renderCard();
  fireEvent.press(s.getByTestId('chat-history-clear'));
  expect(mockClear).not.toHaveBeenCalled();
  const [title, , buttons] = alert.mock.calls[0] as [string, string, { text: string; onPress?: () => Promise<void> }[]];
  expect(title).toBe('Clear your chat history?');
  expect(buttons.map((b) => b.text)).toEqual(['Keep it', 'Clear history']);
  await act(async () => buttons[1].onPress!());
  expect(mockClear).toHaveBeenCalledWith('hh1');
  alert.mockRestore();
});
