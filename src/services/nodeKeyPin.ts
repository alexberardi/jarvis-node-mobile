import * as SecureStore from 'expo-secure-store';

/**
 * Node-key pinning on the phone (jarvis-server docs/SETUP-PARITY.md Q1 (b)): the first public key
 * this phone sees for a node is kept in the OS keychain, next to K2, and the phone seals an add-on's
 * values only to that key. A different key later (a swapped key, or the computer was set up again)
 * is refused until the person looks at both fingerprints and chooses to trust the new one, so a
 * silent swap is stopped and a deliberate one is visible. Not per user: a node's key is the node's.
 */

export interface PinnedKey {
  public_key: string;
  /** The four words jarvisd shows for the key; "" when it sent none. */
  fingerprint: string;
}

// SecureStore keys take only letters, digits, ".", "-" and "_".
const storeKey = (nodeId: string) => `jarvis_nodekey_${nodeId.replace(/[^A-Za-z0-9._-]/g, '_')}`;

export async function pinnedNodeKey(nodeId: string): Promise<PinnedKey | null> {
  const raw = await SecureStore.getItemAsync(storeKey(nodeId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PinnedKey;
  } catch {
    return null;
  }
}

/** trustNodeKey pins this key for the node, replacing any other. */
export async function trustNodeKey(nodeId: string, key: PinnedKey): Promise<void> {
  await SecureStore.setItemAsync(storeKey(nodeId), JSON.stringify(key));
}

/** The node's key is not the one this phone pinned: nothing is sealed to it. */
export class NodeKeyChangedError extends Error {
  constructor(
    readonly nodeId: string,
    readonly pinned: PinnedKey,
    readonly offered: PinnedKey,
  ) {
    super('The computer’s key changed.');
    this.name = 'NodeKeyChangedError';
  }
}

/**
 * checkNodeKey pins the key on first sight and passes; it throws NodeKeyChangedError when the node
 * now offers a different key than the pinned one.
 */
export async function checkNodeKey(nodeId: string, offered: PinnedKey): Promise<void> {
  const pinned = await pinnedNodeKey(nodeId);
  if (!pinned) return trustNodeKey(nodeId, offered);
  if (pinned.public_key !== offered.public_key) throw new NodeKeyChangedError(nodeId, pinned, offered);
}
