import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';

import apiClient from '../../src/api/apiClient';
import { checkAddon, getAddonSetup, saveAddonValues } from '../../src/api/addonSetupApi';
import { fromBase64, hpkeKey, SEALED_INFO } from '../../src/crypto/hpke';
import { NodeKeyChangedError, pinnedNodeKey, trustNodeKey } from '../../src/services/nodeKeyPin';

jest.mock('../../src/config/serviceConfig', () => ({ getCommandCenterUrl: () => 'http://cc' }));
jest.mock('../../src/api/apiClient', () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock('jarvis-crypto', () => ({
  randomBytes: jest.fn(async (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256)).toString('base64url')),
}));

const golden = require('../fixtures/hpke_golden.json') as Record<string, string>;
const post = apiClient.post as jest.Mock;

// The keychain, in memory.
let keychain: Record<string, string>;
beforeEach(() => {
  jest.clearAllMocks();
  keychain = {};
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => keychain[k] ?? null);
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
    keychain[k] = v;
  });
  post.mockResolvedValue({ data: {} });
});

/** open is the node's side: what only the private key can read. */
function open(body: { enc: string; ciphertext: string }, aad: string): Record<string, unknown> {
  const secret = fromBase64(golden.recipient_private_key);
  const e = fromBase64(body.enc);
  const { key, nonce } = hpkeKey(x25519.getSharedSecret(secret, e), e, x25519.getPublicKey(secret), utf8ToBytes(SEALED_INFO));
  return JSON.parse(Buffer.from(gcm(key, nonce, utf8ToBytes(aad)).decrypt(fromBase64(body.ciphertext))).toString('utf8'));
}

const to = { nodeId: 'pc/1', publicKey: golden.recipient_public_key, fingerprint: 'apple banana cherry delta' };

it("seals the values to the node's key, for that node, package and person, and pins the key", async () => {
  const id = await saveAddonValues(to, 'email', 7, { IMAP_PASSWORD: 'hunter2', OLD: null }, 1_798_416_000_000);
  expect(id).toMatch(/^[0-9a-f]{32}$/);
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('http://cc/api/v0/nodes/pc%2F1/secrets/sealed');
  expect(body).toMatchObject({ package: 'email', request_id: id, keys: ['IMAP_PASSWORD', 'OLD'] });
  // jarvisd sees names, never a value.
  expect(JSON.stringify(body)).not.toContain('hunter2');
  expect(open(body, 'pc/1')).toEqual({
    node_id: 'pc/1', package: 'email', user_id: 7, request_id: id, sealed_at: 1_798_416_000, values: { IMAP_PASSWORD: 'hunter2', OLD: null },
  });
  expect(() => open(body, 'pc/2')).toThrow();
  expect(await pinnedNodeKey('pc/1')).toEqual({ public_key: golden.recipient_public_key, fingerprint: 'apple banana cherry delta' });
});

it('refuses to seal to a key other than the pinned one, and sends nothing', async () => {
  await trustNodeKey('pc/1', { public_key: 'b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktMTI=', fingerprint: 'old words here now' });
  const err = await saveAddonValues(to, 'email', 7, { A: 'b' }).catch((e) => e);
  expect(err).toBeInstanceOf(NodeKeyChangedError);
  expect(err.pinned.fingerprint).toBe('old words here now');
  expect(err.offered.fingerprint).toBe('apple banana cherry delta');
  expect(post).not.toHaveBeenCalled();
  // Trusting the new key lets the next save through.
  await trustNodeKey('pc/1', err.offered);
  await saveAddonValues(to, 'email', 7, { A: 'b' });
  expect(post).toHaveBeenCalledTimes(1);
});

it('asks the node for the setup with the draft, and checks with the request id', async () => {
  post.mockResolvedValue({ data: { ok: true, state: 'ready' } });
  await getAddonSetup('pc/1', 'get calendar', { CALENDAR_TYPE: 'icloud' });
  expect(post).toHaveBeenLastCalledWith('http://cc/api/v0/nodes/pc%2F1/packages/get%20calendar/setup', { draft: { CALENDAR_TYPE: 'icloud' } });
  await expect(checkAddon('pc/1', 'email', 'r1')).resolves.toEqual({ ok: true, state: 'ready' });
  expect(post).toHaveBeenLastCalledWith('http://cc/api/v0/nodes/pc%2F1/packages/email/check', { request_id: 'r1' });
  await checkAddon('pc/1', 'email');
  expect(post).toHaveBeenLastCalledWith('http://cc/api/v0/nodes/pc%2F1/packages/email/check', {});
});
