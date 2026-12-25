/** houseRulesApi — pins the URLs, the request bodies and what a 404 means. */
import apiClient from '../../src/api/apiClient';
import { addHouseRule, deleteHouseRule, listHouseRules } from '../../src/api/houseRulesApi';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc.test' }));
jest.mock('../../src/api/apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));
const mocked = apiClient as unknown as { get: jest.Mock; post: jest.Mock; delete: jest.Mock };
const url = 'http://cc.test/api/v0/mobile/household/hh-1/house-rules';

beforeEach(() => jest.clearAllMocks());

it('lists the rules; a server without house rules (404) is null, another failure throws', async () => {
  mocked.get.mockResolvedValueOnce({ data: { rules: [{ id: 'hr_1' }] } });
  expect(await listHouseRules('hh-1')).toEqual([{ id: 'hr_1' }]);
  expect(mocked.get).toHaveBeenCalledWith(url);
  mocked.get.mockRejectedValueOnce({ response: { status: 404 } });
  expect(await listHouseRules('hh-1')).toBeNull();
  mocked.get.mockRejectedValueOnce({ response: { status: 500 } });
  await expect(listHouseRules('hh-1')).rejects.toEqual({ response: { status: 500 } });
});

it('adds a rule, waiting longer than the 60 s the server gives the model', async () => {
  mocked.post.mockResolvedValue({ data: { id: 'hr_2' } });
  expect(await addHouseRule('hh-1', 'Be polite.', 7)).toEqual({ id: 'hr_2' });
  const [to, body, config] = mocked.post.mock.calls[0];
  expect([to, body]).toEqual([url, { text: 'Be polite.', person_id: 7 }]);
  expect(config.timeout).toBeGreaterThan(60000);
});

it('removes a rule; one already gone is fine, another failure throws', async () => {
  mocked.delete.mockResolvedValueOnce({});
  await deleteHouseRule('hh-1', 'hr_1');
  expect(mocked.delete).toHaveBeenCalledWith(`${url}/hr_1`);
  mocked.delete.mockRejectedValueOnce({ response: { status: 404 } });
  await deleteHouseRule('hh-1', 'hr_1');
  mocked.delete.mockRejectedValueOnce({ response: { status: 403 } });
  await expect(deleteHouseRule('hh-1', 'hr_1')).rejects.toEqual({ response: { status: 403 } });
});
