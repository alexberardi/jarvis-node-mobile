import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useThread } from '../../src/hooks/useThread';

const mockGet = jest.fn();
let mockCleared: (() => void) | null = null;
jest.mock('../../src/api/threadApi', () => ({
  getThread: (...a: unknown[]) => mockGet(...a),
  onThreadCleared: (fn: () => void) => {
    mockCleared = fn;
    return () => {
      mockCleared = null;
    };
  },
}));

const msg = (id: number) => ({ id, role: 'user', source: 'chat', text: `m${id}`, inbox_item_id: null, category: '', created_at: '' });
const page = (from: number, n: number) => ({ messages: Array.from({ length: n }, (_, i) => msg(from + i)), retention_days: 90 });

beforeEach(() => mockGet.mockReset());

it('loads the newest page, then older ones in front', async () => {
  mockGet.mockResolvedValueOnce(page(51, 50)).mockResolvedValueOnce(page(41, 10));
  const { result } = renderHook(() => useThread('hh'));
  await waitFor(() => expect(result.current.messages).toHaveLength(50));
  expect(mockGet).toHaveBeenCalledWith('hh', undefined, 50);
  expect(result.current.hasOlder).toBe(true);
  act(() => result.current.loadOlder());
  await waitFor(() => expect(result.current.messages).toHaveLength(60));
  expect(mockGet).toHaveBeenLastCalledWith('hh', 51, 50);
  expect(result.current.messages[0].id).toBe(41);
  expect(result.current.hasOlder).toBe(false);
});

it('shows no history when the server has no thread', async () => {
  mockGet.mockRejectedValue(new Error('404'));
  const { result } = renderHook(() => useThread('hh'));
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  expect(result.current.messages).toEqual([]);
  expect(result.current.hasOlder).toBe(false);
});

it('drops a reply from the household it left', async () => {
  let resolveOld: (v: unknown) => void = () => {};
  mockGet.mockImplementationOnce(() => new Promise((r) => (resolveOld = r))).mockResolvedValueOnce(page(1, 2));
  const { result, rerender } = renderHook(({ hh }: { hh: string }) => useThread(hh), { initialProps: { hh: 'a' } });
  rerender({ hh: 'b' });
  await waitFor(() => expect(result.current.messages).toHaveLength(2));
  await act(async () => resolveOld(page(100, 5)));
  expect(result.current.messages.map((m) => m.id)).toEqual([1, 2]);
});

it('reloads when the history is cleared', async () => {
  mockGet.mockResolvedValueOnce(page(1, 3)).mockResolvedValueOnce({ messages: [], retention_days: 90 });
  const { result } = renderHook(() => useThread('hh'));
  await waitFor(() => expect(result.current.messages).toHaveLength(3));
  act(() => mockCleared!());
  await waitFor(() => expect(result.current.messages).toHaveLength(0));
});
