import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useChat } from '../../src/hooks/useChat';
import { fetchNodeTools, sendChatMessage, warmupChat } from '../../src/api/chatApi';

// History's Continue and the tools_changed notice: the real useChat, only the chatApi leaves mocked.

jest.mock('../../src/api/chatApi', () => ({
  sendChatMessage: jest.fn(),
  fetchNodeTools: jest.fn(),
  warmupChat: jest.fn(),
}));
jest.mock('../../src/contexts/ToolsContext', () => ({
  useToolsVersion: () => ({ toolsVersion: 0 }),
}));

const tool = { type: 'function', function: { name: 'get_weather', description: 'Weather' } };
const PAST = [
  { id: 't1', role: 'user' as const, content: 'lights?', timestamp: 1 },
  { id: 't2', role: 'assistant' as const, content: 'They are on.', timestamp: 2 },
];
const TC = { added: ['Get calendar events'], removed: [] };

beforeEach(() => {
  jest.clearAllMocks();
  (fetchNodeTools as jest.Mock).mockResolvedValue({ client_tools: [tool], available_commands: [], cached: false });
  (warmupChat as jest.Mock).mockResolvedValue({ conversation_id: 'warm-1', tools_loaded: 1 });
});

const ready = async (nodeId = 'n1') => {
  const hook = renderHook(({ node }: { node: string }) => useChat({ nodeId: node, householdId: 'hh', accessToken: 'tok' }), {
    initialProps: { node: nodeId },
  });
  await waitFor(() => expect(hook.result.current.warmupState).toBe('ready'));
  return hook;
};

it('keeps the tools_changed a reply reports, until a new conversation', async () => {
  (sendChatMessage as jest.Mock).mockImplementation(async (_req, _tok, onEvent) => {
    onEvent({ type: 'done', conversation_id: 'c1', full_text: 'ok', tools_changed: TC });
  });
  const { result } = await ready();
  expect(result.current.toolsChanged).toBeNull();
  act(() => result.current.sendMessage('hi'));
  await waitFor(() => expect(result.current.toolsChanged).toEqual(TC));
  act(() => result.current.clearConversation());
  expect(result.current.toolsChanged).toBeNull();
  expect(result.current.messages).toEqual([]);
});

it('continueConversation shows the past messages and sends into that conversation', async () => {
  (sendChatMessage as jest.Mock).mockResolvedValue(undefined);
  const { result } = await ready();
  act(() => result.current.continueConversation('c-old', PAST, TC));
  expect(result.current.messages).toEqual(PAST);
  expect(result.current.conversationId).toBe('c-old');
  expect(result.current.toolsChanged).toEqual(TC);
  act(() => result.current.sendMessage('and the porch?'));
  expect((sendChatMessage as jest.Mock).mock.calls[0][0].conversation_id).toBe('c-old');
});

it("a switch to the conversation's node does not swap in a freshly warmed one", async () => {
  const { result, rerender } = await ready('n1');
  (warmupChat as jest.Mock).mockResolvedValue({ conversation_id: 'warm-2', tools_loaded: 1 });
  act(() => result.current.continueConversation('c-old', PAST, null, 'n2'));
  rerender({ node: 'n2' });
  await waitFor(() => expect(warmupChat).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.warmupState).toBe('ready'));
  expect(result.current.conversationId).toBe('c-old');
  expect(result.current.messages).toEqual(PAST);
});

it("a New conversation's warmup that lands after Continue does not replace the continued one", async () => {
  const { result } = await ready();
  let land: (v: unknown) => void = () => {};
  (warmupChat as jest.Mock).mockReturnValueOnce(new Promise((r) => (land = r)));
  act(() => result.current.clearConversation());
  act(() => result.current.continueConversation('c-old', PAST));
  await act(async () => land({ conversation_id: 'warm-late', tools_loaded: 1 }));
  expect(result.current.conversationId).toBe('c-old');
  expect(result.current.warmupState).toBe('ready');
});
