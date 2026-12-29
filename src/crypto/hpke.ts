import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { expand, extract } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { randomBytes } from 'jarvis-crypto';

/*
 * HPKE base mode (RFC 9180), DHKEM(X25519, HKDF-SHA256) / HKDF-SHA256 / AES-128-GCM, one message
 * per seal: how the phone seals an add-on's values to its node's key, so jarvisd only relays them
 * (jarvis-server docs/SETUP-PARITY.md Q1). A port of the web's web/admin/src/lib/hpke.ts; both test
 * against the agent's golden vector (__tests__/fixtures/hpke_golden.json). Pure JavaScript, so it
 * is the same on Android and iOS; only the randomness comes from the OS (jarvis-crypto), because
 * Hermes has no crypto.getRandomValues.
 */

export const SEALED_INFO = 'jarvis sealed secrets v1';

const VERSION = utf8ToBytes('HPKE-v1');
const KEM = concatBytes(utf8ToBytes('KEM'), Uint8Array.of(0, 0x20));
const SUITE = concatBytes(utf8ToBytes('HPKE'), Uint8Array.of(0, 0x20, 0, 1, 0, 1));
const NONE = new Uint8Array();

const labeledExtract = (suite: Uint8Array, salt: Uint8Array, label: string, ikm: Uint8Array) =>
  extract(sha256, concatBytes(VERSION, suite, utf8ToBytes(label), ikm), salt);

const labeledExpand = (suite: Uint8Array, prk: Uint8Array, label: string, info: Uint8Array, length: number) =>
  expand(sha256, prk, concatBytes(Uint8Array.of(length >> 8, length & 255), VERSION, suite, utf8ToBytes(label), info), length);

/** hpkeKey is the message's AES-128 key and nonce, the same on both sides of the exchange `dh`. */
export function hpkeKey(dh: Uint8Array, enc: Uint8Array, recipient: Uint8Array, info: Uint8Array): { key: Uint8Array; nonce: Uint8Array } {
  const shared = labeledExpand(KEM, labeledExtract(KEM, NONE, 'eae_prk', dh), 'shared_secret', concatBytes(enc, recipient), 32);
  const context = concatBytes(Uint8Array.of(0), labeledExtract(SUITE, NONE, 'psk_id_hash', NONE), labeledExtract(SUITE, NONE, 'info_hash', info));
  const secret = labeledExtract(SUITE, shared, 'secret', NONE);
  return { key: labeledExpand(SUITE, secret, 'key', context, 16), nonce: labeledExpand(SUITE, secret, 'base_nonce', context, 12) };
}

export const toBase64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
/** fromBase64 reads standard or URL-safe base64 (jarvis-crypto answers base64url). */
export const fromBase64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));

/** osRandom is n bytes from the OS's secure random source. */
export const osRandom = async (n: number) => fromBase64(await randomBytes(n));

/**
 * hpkeSeal seals plaintext to a base64 X25519 public key; both results are base64. `seed` is the
 * ephemeral key's 32 random bytes (osRandom(32)).
 */
export function hpkeSeal(publicKey: string, info: string, aad: string, plaintext: string, seed: Uint8Array): { enc: string; ciphertext: string } {
  const recipient = fromBase64(publicKey);
  const ephemeral = x25519.keygen(seed);
  // Throws on a low-order public key, whose shared secret anyone could know.
  const dh = x25519.getSharedSecret(ephemeral.secretKey, recipient);
  const { key, nonce } = hpkeKey(dh, ephemeral.publicKey, recipient, utf8ToBytes(info));
  const sealed = gcm(key, nonce, utf8ToBytes(aad)).encrypt(utf8ToBytes(plaintext));
  return { enc: toBase64(ephemeral.publicKey), ciphertext: toBase64(sealed) };
}

/** randomId is a request id: 32 hex characters. */
export const randomId = async () => bytesToHex(await osRandom(16));
