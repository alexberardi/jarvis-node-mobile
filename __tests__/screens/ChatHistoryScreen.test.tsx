import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

import { PaperWrapper } from '../testUtils';
import ChatHistoryScreen from '../../src/screens/Chat/ChatHistoryScreen';
import ConversationScreen from '../../src/screens/Chat/ConversationScreen';
import { consumeContinueChat, consumePendingIntent } from '../../src/navigation/deepLinks';

const mockNavigate = jest.fn();
let mockParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh1' } }),
}));
jest.mock('../../src/components/ChatBubble', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: ({ message }: any) => <Text>{message.content}</Text> };
});

const mockList = jest.fn();
const mockGet = jest.fn();
jest.mock('../../src/api/conversationsApi', () => ({
  ...jest.requireActual('../../src/api/conversationsApi'),
  listConversations: (...a: unknown[]) => mockList(...a),
  getConversation: (...a: unknown[]) => mockGet(...a),
}));

const conv = (id: string, text: string, open = false) => ({
  id,
  node_id: 'node-1',
  first_user_text: text,
  started_at: '2026-12-27T10:00:00Z',
  last_at: '2026-12-27T10:05:00Z',
  open,
});
const msg = (id: number, role: string, text: string) => ({
  id,
  role,
  source: 'chat',
  text,
  inbox_item_id: null,
  category: '',
  created_at: '2026-12-27T10:00:00Z',
});

const renderIn = (el: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <PaperWrapper>{el}</PaperWrapper>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  consumeContinueChat();
  consumePendingIntent();
});

describe('ChatHistoryScreen', () => {
  it('lists conversations newest first by first line, and opens one', async () => {
    mockList.mockResolvedValue({ conversations: [conv('c2', 'turn on the porch light'), conv('c1', 'what is on tomorrow')], next_before: null });
    const s = renderIn(<ChatHistoryScreen />);
    await s.findByText('turn on the porch light');
    expect(mockList).toHaveBeenCalledWith('hh1', null);
    const rows = s.getAllByTestId(/^conversation-/).map((r) => r.props.testID);
    expect(rows).toEqual(['conversation-c2', 'conversation-c1']);
    fireEvent.press(s.getByTestId('conversation-c2'));
    expect(mockNavigate).toHaveBeenCalledWith('Conversation', { id: 'c2', nodeId: 'node-1' });
  });

  it('loads the next page from next_before', async () => {
    mockList
      .mockResolvedValueOnce({ conversations: [conv('c2', 'newer')], next_before: 7 })
      .mockResolvedValueOnce({ conversations: [conv('c1', 'older')], next_before: null });
    const s = renderIn(<ChatHistoryScreen />);
    await s.findByText('newer');
    fireEvent(s.getByTestId('history-list'), 'onEndReached');
    await s.findByText('older');
    expect(mockList).toHaveBeenLastCalledWith('hh1', 7);
  });

  it('says when there are none', async () => {
    mockList.mockResolvedValue({ conversations: [], next_before: null });
    const s = renderIn(<ChatHistoryScreen />);
    await s.findByText('No past conversations yet.');
  });
});

describe('ConversationScreen', () => {
  beforeEach(() => {
    mockParams = { id: 'c1', nodeId: 'node-1' };
  });

  it('shows a closed conversation read-only, without Continue', async () => {
    mockGet.mockResolvedValue({ id: 'c1', open: false, messages: [msg(1, 'user', 'lights?'), msg(2, 'assistant', 'They are on.')] });
    const s = renderIn(<ConversationScreen />);
    await s.findByText('They are on.');
    expect(s.getByText('lights?')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('hh1', 'c1');
    expect(s.queryByTestId('conversation-continue')).toBeNull();
    expect(s.queryByTestId('chat-input')).toBeNull();
  });

  it('Continue on an open one hands it to the chat, with its node and tools_changed', async () => {
    const tc = { added: ['Get calendar events'], removed: [] };
    mockGet.mockResolvedValue({ id: 'c1', open: true, messages: [msg(1, 'user', 'lights?')], tools_changed: tc });
    const s = renderIn(<ConversationScreen />);
    fireEvent.press(await s.findByTestId('conversation-continue'));
    expect(consumePendingIntent()).toBe('chat');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } }));
    expect(consumeContinueChat()).toEqual({
      id: 'c1',
      nodeId: 'node-1',
      toolsChanged: tc,
      messages: [{ id: 't1', role: 'user', content: 'lights?', timestamp: Date.parse('2026-12-27T10:00:00Z') }],
    });
  });
});
