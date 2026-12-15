import { parseSSE } from '../../src/api/liveApi';

jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { post: jest.fn() },
  getCurrentAccessToken: jest.fn(),
  refreshAuthToken: jest.fn(),
}));
jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc' }));

describe('parseSSE', () => {
  it('splits complete events and keeps the one still arriving', () => {
    const text =
      'event: frame\ndata: {"jpeg":"AAA","width":10,"height":20}\n\n' +
      ': keepalive\n\n' +
      'event: state\ndata: {"watchers":[],"held_by":null}\n\n' +
      'event: frame\ndata: {"jpeg":"BB';
    const { events, rest } = parseSSE(text);
    expect(events).toEqual([
      { kind: 'frame', jpeg: 'AAA', width: 10, height: 20 },
      { kind: 'state', watchers: [], held_by: null },
    ]);
    expect(rest).toBe('event: frame\ndata: {"jpeg":"BB');
    expect(parseSSE(rest + 'B","width":1,"height":1}\n\nevent: end\ndata: {}\n\n').events).toEqual([
      { kind: 'frame', jpeg: 'BBB', width: 1, height: 1 },
      { kind: 'end' },
    ]);
  });

  it('skips unknown and malformed events', () => {
    expect(parseSSE('event: other\ndata: {}\n\nevent: frame\ndata: {nope\n\n').events).toEqual([]);
  });
});
