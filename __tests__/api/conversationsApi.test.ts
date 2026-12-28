import apiClient from '../../src/api/apiClient';
import { getConversation, listConversations, toolsChangedNotice } from '../../src/api/conversationsApi';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc.test' }));
jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

const get = apiClient.get as jest.Mock;

beforeEach(() => get.mockReset().mockResolvedValue({ data: { ok: 1 } }));

it('lists a page, passing before only when set', async () => {
  await listConversations('hh 1');
  expect(get).toHaveBeenLastCalledWith('http://cc.test/api/v0/mobile/household/hh%201/conversations', { params: { limit: 20 } });
  await listConversations('hh', 42, 10);
  expect(get).toHaveBeenLastCalledWith('http://cc.test/api/v0/mobile/household/hh/conversations', { params: { limit: 10, before: 42 } });
});

it('reads one conversation', async () => {
  expect(await getConversation('hh', 'c/1')).toEqual({ ok: 1 });
  expect(get).toHaveBeenLastCalledWith('http://cc.test/api/v0/mobile/household/hh/conversations/c%2F1');
});

describe('toolsChangedNotice', () => {
  it('names what was added, in one line', () => {
    expect(toolsChangedNotice({ added: ['Get calendar events'], removed: [] })).toBe(
      'Get calendar events was added. Start a new conversation to use it.',
    );
    expect(toolsChangedNotice({ added: ['A', 'B'], removed: ['C'] })).toBe('A and B were added. Start a new conversation to use them.');
    expect(toolsChangedNotice({ added: ['A', 'B', 'C', 'D'], removed: [] })).toBe(
      'A, B and 2 more were added. Start a new conversation to use them.',
    );
  });

  it('names what was removed when nothing was added', () => {
    expect(toolsChangedNotice({ added: [], removed: ['Play music'] })).toBe(
      'Play music was removed. Start a new conversation to catch up.',
    );
  });

  it('says nothing without a change', () => {
    expect(toolsChangedNotice(null)).toBeNull();
    expect(toolsChangedNotice({ added: [], removed: [] })).toBeNull();
  });
});
