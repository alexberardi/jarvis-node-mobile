import { getCommandCenterUrl } from '../config/serviceConfig';
import { hpkeSeal, osRandom, randomId, SEALED_INFO } from '../crypto/hpke';
import { checkNodeKey } from '../services/nodeKeyPin';
import apiClient from './apiClient';

/**
 * An add-on's Secrets page (jarvis-server docs/SETUP-PARITY.md, build items 3 and 8), the same
 * routes the web's api/addonSetup.ts uses. The node says what the add-on needs from the caller and
 * whether it works; values go to the node sealed to its (pinned) key, so jarvisd relays them
 * without reading them.
 */

/** SetupField is one setting the add-on declares; a sensitive one never carries its value. */
export interface SetupField {
  key: string;
  /** "user": each person has their own. */
  scope: string;
  description: string;
  value_type: string;
  required: boolean;
  is_sensitive: boolean;
  friendly_name?: string;
  enum_values?: string[];
  /** Picking a value fills in others: value -> key -> value. */
  presets?: Record<string, Record<string, string>>;
  /** Shown only while each named field has one of these values. */
  show_when?: Record<string, string[]>;
  /** The real choices, when the add-on can list them. */
  options?: { value: string; label: string }[];
  is_set: boolean;
  value?: string;
}

/** AddonSignIn is a shared sign-in the add-on can use, and the setting that picks it. */
export interface AddonSignIn {
  provider: string;
  setting?: { key: string; value: string } | null;
}

/** OwnSignIn is an add-on's own OAuth provider (Spotify, Home Assistant), as its computer describes it. */
export interface OwnSignIn {
  provider: string;
  friendly_name: string;
  /** A browser can sign in (PKCE, no secret): the web add-on page does it. */
  browser: boolean;
  /** The person has a token of theirs on that computer. */
  signed_in: boolean;
}

export interface AddonSetupOk {
  ok: true;
  name: string;
  title: string;
  fields: SetupField[];
  sign_ins: AddonSignIn[];
  own_sign_ins?: OwnSignIn[];
  /** Markdown, as the add-on wrote it. */
  setup_guide?: unknown;
  example?: string;
}

export interface AddonRefusal {
  ok: false;
  /** no_answer, not_installed or failed. */
  code: string;
  error: string;
}

export interface AddonCheckOk {
  ok: true;
  state: 'ready' | 'failed' | 'unchecked' | 'refused' | 'waiting';
  message?: string;
}

const node = (id: string) => `${getCommandCenterUrl()}/api/v0/nodes/${encodeURIComponent(id)}`;
const addon = (id: string, pkg: string) => `${node(id)}/packages/${encodeURIComponent(pkg)}`;

/** getAddonSetup reads the add-on's sign-ins and fields. draft: choices not saved yet, never a secret. */
export const getAddonSetup = async (nodeId: string, pkg: string, draft: Record<string, string>): Promise<AddonSetupOk | AddonRefusal> =>
  (await apiClient.post<AddonSetupOk | AddonRefusal>(`${addon(nodeId, pkg)}/setup`, { draft })).data;

/** checkAddon tries the add-on for the caller, after the sealed write `requestId` names was applied. */
export const checkAddon = async (nodeId: string, pkg: string, requestId?: string): Promise<AddonCheckOk | AddonRefusal> =>
  (await apiClient.post<AddonCheckOk | AddonRefusal>(`${addon(nodeId, pkg)}/check`, requestId ? { request_id: requestId } : {})).data;

export type SealedValues = Record<string, string | null>;

/**
 * saveAddonValues seals values (null clears one) to the node's key and sends them; it returns the
 * write's request id. It throws NodeKeyChangedError, sending nothing, when the node's key is not
 * the one this phone pinned.
 */
export async function saveAddonValues(
  to: { nodeId: string; publicKey: string; fingerprint?: string | null },
  pkg: string,
  userId: number,
  values: SealedValues,
  now = Date.now(),
): Promise<string> {
  await checkNodeKey(to.nodeId, { public_key: to.publicKey, fingerprint: to.fingerprint ?? '' });
  const requestId = await randomId();
  const plaintext = JSON.stringify({
    node_id: to.nodeId,
    package: pkg,
    user_id: userId,
    request_id: requestId,
    sealed_at: Math.floor(now / 1000),
    values,
  });
  await apiClient.post(`${node(to.nodeId)}/secrets/sealed`, {
    package: pkg,
    request_id: requestId,
    keys: Object.keys(values),
    ...hpkeSeal(to.publicKey, SEALED_INFO, to.nodeId, plaintext, await osRandom(32)),
  });
  return requestId;
}
