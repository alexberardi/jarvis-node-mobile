/** checkinApi — pins the digest URL and what a 404 (older server) means. */
import apiClient from '../../src/api/apiClient';
import { getCheckinDigest } from '../../src/api/checkinApi';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc.test' }));
jest.mock('../../src/api/apiClient', () => ({ __esModule: true, default: { get: jest.fn() } }));
const mocked = apiClient as unknown as { get: jest.Mock };

it('reads the digest; a server without it (404) is null, another failure throws', async () => {
  const digest = { needs_you: [], good_to_know: [], filed: 3, brief_at: null };
  mocked.get.mockResolvedValueOnce({ data: digest });
  expect(await getCheckinDigest('hh 1')).toEqual(digest);
  expect(mocked.get).toHaveBeenCalledWith('http://cc.test/api/v0/mobile/household/hh%201/checkin/digest');
  mocked.get.mockRejectedValueOnce({ response: { status: 404 } });
  expect(await getCheckinDigest('hh')).toBeNull();
  mocked.get.mockRejectedValueOnce({ response: { status: 500 } });
  await expect(getCheckinDigest('hh')).rejects.toEqual({ response: { status: 500 } });
});
