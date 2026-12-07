/**
 * facesApi claim and added-faces calls (jarvis-server docs/cc/faces.md): "That's me" posts no
 * body, "This is…" posts the member's user_id, and a member removes faces others saved to them.
 */
import apiClient from '../../src/api/apiClient';
import { claimStranger, removeAddedFaces } from '../../src/api/facesApi';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc.test' }));
jest.mock('../../src/api/apiClient', () => ({ __esModule: true, default: { post: jest.fn(), delete: jest.fn() } }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));

const client = apiClient as unknown as { post: jest.Mock; delete: jest.Mock };
const FACES = 'http://cc.test/api/v0/households/h%201/faces';

beforeEach(() => {
  jest.clearAllMocks();
  client.post.mockResolvedValue({ status: 204 });
  client.delete.mockResolvedValue({ status: 204 });
});

it('"That\'s me" claims a stranger with no body', async () => {
  await claimStranger('h 1', 'g/1');
  expect(client.post).toHaveBeenCalledWith(`${FACES}/strangers/g%2F1/claim`);
});

it('"This is…" claims a stranger for another member by user_id', async () => {
  await claimStranger('h 1', 'g1', 11);
  expect(client.post).toHaveBeenCalledWith(`${FACES}/strangers/g1/claim`, { user_id: 11 });
});

it('removes faces someone else added to the caller', async () => {
  await removeAddedFaces('h 1', 'g9');
  expect(client.delete).toHaveBeenCalledWith(`${FACES}/me/added/g9`);
});
