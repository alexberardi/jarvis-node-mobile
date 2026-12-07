import { nodeNeedsK2 } from '../../src/api/nodeApi';
import { pushConfigToNode } from '../../src/api/smartHomeApi';
import { encryptAndPushConfig } from '../../src/services/configPushService';
import { getK2 } from '../../src/services/k2Service';

jest.mock('jarvis-crypto', () => ({
  randomBytes: jest.fn().mockResolvedValue('nonce'),
  aesGcmEncrypt: jest.fn().mockResolvedValue({ ciphertext: 'ct', tag: 'tag' }),
}));
jest.mock('../../src/services/k2Service', () => ({ getK2: jest.fn() }));
jest.mock('../../src/api/nodeApi', () => ({ nodeNeedsK2: jest.fn() }));
jest.mock('../../src/api/smartHomeApi', () => ({ pushConfigToNode: jest.fn() }));

describe('encryptAndPushConfig', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getK2 as jest.Mock).mockResolvedValue({ k2: 'old', kid: 'k', nodeId: 'n1', createdAt: 'x' });
  });

  it('pushes when the node has its key', async () => {
    (nodeNeedsK2 as jest.Mock).mockResolvedValue(false);
    await encryptAndPushConfig('n1', 'node_config', { a: 1 });
    expect(pushConfigToNode).toHaveBeenCalledWith('n1', { config_type: 'node_config', ciphertext: 'ct', nonce: 'nonce', tag: 'tag' });
  });

  it('refuses to seal a push with a key the node no longer has (reset)', async () => {
    (nodeNeedsK2 as jest.Mock).mockResolvedValue(true);
    await expect(encryptAndPushConfig('n1', 'node_config', { a: 1 })).rejects.toThrow(/needs a new encryption key/);
    expect(pushConfigToNode).not.toHaveBeenCalled();
  });
});
