import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

import { fromBase64, hpkeKey, hpkeSeal, osRandom, randomId, SEALED_INFO, toBase64 } from '../../src/crypto/hpke';

// The OS's random source, base64url as jarvis-crypto answers it.
jest.mock('jarvis-crypto', () => ({
  randomBytes: jest.fn(async (n: number) =>
    Buffer.from(Array.from({ length: n }, () => Math.floor(Math.random() * 256))).toString('base64url'),
  ),
}));

// The vector the agent and the web test against too (jarvis-server internal/agent/nodesettings/testdata).
const golden = require('../fixtures/hpke_golden.json') as Record<string, string>;

function open(privateKey: string, enc: string, ciphertext: string, info: string, aad: string): string {
  const secret = fromBase64(privateKey);
  const e = fromBase64(enc);
  const { key, nonce } = hpkeKey(x25519.getSharedSecret(secret, e), e, x25519.getPublicKey(secret), utf8ToBytes(info));
  return Buffer.from(gcm(key, nonce, utf8ToBytes(aad)).decrypt(fromBase64(ciphertext))).toString('utf8');
}

describe('hpke', () => {
  it("opens the agent's golden vector", () => {
    expect(golden.info).toBe(SEALED_INFO);
    expect(open(golden.recipient_private_key, golden.enc, golden.ciphertext, golden.info, golden.aad)).toBe(golden.plaintext);
  });

  it('seals so that only that key, for that node, opens it', async () => {
    const a = hpkeSeal(golden.recipient_public_key, SEALED_INFO, 'pc1', 'ключ', await osRandom(32));
    expect(open(golden.recipient_private_key, a.enc, a.ciphertext, SEALED_INFO, 'pc1')).toBe('ключ');
    expect(() => open(golden.recipient_private_key, a.enc, a.ciphertext, SEALED_INFO, 'pc2')).toThrow();
    // A fresh key each time: the same value never looks the same twice.
    expect(hpkeSeal(golden.recipient_public_key, SEALED_INFO, 'pc1', 'ключ', await osRandom(32)).ciphertext).not.toBe(a.ciphertext);
  });

  it('refuses a key that is not one', async () => {
    const seed = await osRandom(32);
    expect(() => hpkeSeal(toBase64(new Uint8Array(32)), SEALED_INFO, 'pc1', 'x', seed)).toThrow();
    expect(() => hpkeSeal('AAAA', SEALED_INFO, 'pc1', 'x', seed)).toThrow();
  });

  it('reads base64url and makes request ids from the OS', async () => {
    expect(Array.from(fromBase64('-_8'))).toEqual([251, 255]);
    const id = await randomId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(await randomId()).not.toBe(id);
  });
});
