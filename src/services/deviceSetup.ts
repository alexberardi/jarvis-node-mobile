/**
 * The logic behind "Add to your home" (jarvis-server docs/SIMPLE-SETUP.md, simple setup 5a): what
 * a find is called, what someone may type by hand, and "bring them in" (one device scan, then an
 * import into rooms). The web does the same in web/admin/src/lib/deviceSetup.ts and lan.ts.
 */
import { listNodes } from '../api/nodeApi';
import {
  createRoom,
  importDevices,
  listRooms,
  type NodeOption,
  pollDeviceScan,
  requestDeviceScan,
  type SmartHomeConfig,
} from '../api/smartHomeApi';
import type { DiscoveredDeviceResult, LANDevice, LANKind } from '../types/SmartHome';
import { anySet, collectCredentials, type Credential, needsSetup } from '../utils/credentials';
import { hasK2 } from './k2Service';
import { fetchSettingsSnapshot } from './settingsSnapshotFetch';

export const kindNames: Record<LANKind, string> = {
  home_assistant: 'Home Assistant',
  hue: 'Hue bridge',
  tv: 'TV',
  camera: 'Camera',
  speaker: 'Jarvis speaker',
};
export const kindIcons: Record<LANKind, string> = {
  home_assistant: 'home-assistant',
  hue: 'lightbulb-group-outline',
  tv: 'television',
  camera: 'doorbell-video',
  speaker: 'speaker-wireless',
};
/** What to search the Pantry for to find the add-on that controls a kind. */
export const addonSearch: Record<Exclude<LANKind, 'speaker'>, string> = {
  home_assistant: 'Home Assistant',
  hue: 'Hue',
  tv: 'TV',
  camera: 'Camera',
};
/** The kinds the smart home screen takes. */
export const isSmartHome = (d: LANDevice): boolean => ['home_assistant', 'hue', 'tv'].includes(d.kind);
export const rowKey = (d: LANDevice): string => `${d.kind} ${d.address}`;
/** For Advanced: "Home: 192.168.1.10:8123 (_home-assistant._tcp)". */
export const technicalLine = (d: LANDevice): string =>
  `${d.name}: ${d.address}${d.port ? `:${d.port}` : ''} (${d.service})`;

/** A server's own words for an error, else the error's, else the fallback. */
export const detailOf = (err: unknown, fallback = 'Something went wrong.'): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  return err instanceof Error && err.message ? err.message : fallback;
};
export const statusOf = (err: unknown): number | undefined =>
  (err as { response?: { status?: number } })?.response?.status;

export const ADDRESS_HINT = 'Type an address in your home, like 192.168.1.20 or doorbell.local.';

/**
 * parseLANAddress takes a private IPv4 address or a .local name, with an optional port. Anything
 * else (a public host, a URL) is null: these screens only point at devices in the home.
 */
export function parseLANAddress(raw: string): { host: string; port?: number } | null {
  const m = raw.trim().match(/^([a-z0-9.-]+?)(?::(\d{1,5}))?$/i);
  if (!m) return null;
  const [, host, p] = m;
  const port = p ? Number(p) : undefined;
  if (port !== undefined && (port < 1 || port > 65535)) return null;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return null;
    const lan = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
    return lan ? { host, port } : null;
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/i.test(host) ? { host: host.toLowerCase(), port } : null;
}

/** The node that looks for devices: the primary one when it is online, else any that is. */
export const defaultNode = (config: SmartHomeConfig): NodeOption | undefined =>
  config.nodes.find((n) => n.node_id === config.primary_node_id && n.online) ?? config.nodes.find((n) => n.online);

/** Thrown when the screen that asked has gone. */
export class Cancelled extends Error {}
const stopIf = (signal: AbortSignal) => {
  if (signal.aborted) throw new Cancelled('Cancelled');
};
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const SCAN_POLL_MS = 2000;
export const SCAN_TIMEOUT_MS = 2 * 60 * 1000;

async function scan(nodeId: string, signal: AbortSignal): Promise<DiscoveredDeviceResult[]> {
  const { id } = await requestDeviceScan(nodeId);
  const deadline = Date.now() + SCAN_TIMEOUT_MS;
  for (;;) {
    stopIf(signal);
    let result;
    try {
      result = await pollDeviceScan(nodeId, id);
    } catch (err) {
      // A blip on the network is worth another try; the server saying no is not.
      const status = statusOf(err);
      if (status && status < 500) throw err;
    }
    stopIf(signal);
    if (result?.status === 'completed') return result.devices ?? [];
    if (result?.status === 'failed') throw new Error(result.error_message || 'The scan failed.');
    if (Date.now() > deadline) throw new Error("The scan didn't finish in time.");
    await sleep(SCAN_POLL_MS);
  }
}

const roomName = (d: DiscoveredDeviceResult) => (d.area ?? d.room_name ?? '').trim();

type Want = (d: DiscoveredDeviceResult, found: DiscoveredDeviceResult[]) => boolean;

export interface ScanImport {
  node: NodeOption;
  found: DiscoveredDeviceResult[];
  imported: DiscoveredDeviceResult[];
}

/**
 * scanAndImport brings devices in: one scan on the household's default node, then an import of
 * what is new and wanted, each in the room its integration names (Home Assistant's area), making
 * the rooms that don't exist yet.
 */
export async function scanAndImport(
  hh: string,
  config: SmartHomeConfig,
  signal: AbortSignal,
  want: Want,
): Promise<ScanImport> {
  const node = defaultNode(config);
  if (!node) throw new Error('No Jarvis speaker is online to look for devices.');
  const found = await scan(node.node_id, signal);
  const imported = found.filter((d) => !d.already_registered && want(d, found));
  if (imported.length === 0) return { node, found, imported };

  const rooms = new Map((await listRooms(hh)).map((r) => [r.name.trim().toLowerCase(), r.id]));
  for (const name of new Set(imported.map(roomName).filter(Boolean))) {
    stopIf(signal);
    if (!rooms.has(name.toLowerCase())) rooms.set(name.toLowerCase(), (await createRoom(hh, { name })).id);
  }
  stopIf(signal);
  await importDevices(
    hh,
    imported.map((d) => ({
      entity_id: d.entity_id,
      name: d.name,
      domain: d.domain,
      room_id: rooms.get(roomName(d).toLowerCase()),
      device_class: d.device_class ?? undefined,
      manufacturer: d.manufacturer ?? undefined,
      model: d.model ?? undefined,
      source: 'direct' as const,
      protocol: d.protocol ?? undefined,
      local_ip: d.local_ip ?? undefined,
      mac_address: d.mac_address ?? undefined,
      cloud_id: d.cloud_id ?? undefined,
    })),
    node.node_id,
  );
  return { node, found, imported };
}

const isCamera = (d: DiscoveredDeviceResult) => d.domain === 'camera';
/**
 * cameraFor picks the scan's camera at an address; when none reports that address (a .local name,
 * or a camera that doesn't say), every camera.
 */
export const cameraFor = (host: string): Want => (d, found) =>
  isCamera(d) && (d.local_ip === host || !found.some((f) => isCamera(f) && f.local_ip === host));

/**
 * The add-on settings on one node, or null when this phone can't read them (no key for the node,
 * or it didn't answer): the caller then goes on without them.
 */
export async function readNodeCredentials(hh: string, nodeId: string): Promise<Credential[] | null> {
  try {
    const node = (await listNodes(hh)).find((n) => n.node_id === nodeId);
    if (!node || node.needs_k2 || !(await hasK2(nodeId))) return null;
    return collectCredentials([{ nodeId, snapshot: await fetchSettingsSnapshot(nodeId) }]);
  } catch {
    return null;
  }
}

/** The Home Assistant add-on's own sign-in, when it is installed and still has to be done. */
export const homeAssistantSignIn = (credentials: Credential[] | null): Credential | undefined =>
  credentials?.find((c) => c.auth?.provider === 'home_assistant' && (needsSetup(c) || !anySet(c)));

export interface CameraPassword {
  brand: string;
  /** The add-on setting it is saved as, and that setting's scope. */
  key: string;
}

/**
 * The camera add-on's password for this camera: the installed add-on whose name starts with a
 * word of the camera's ("Reolink" for "Reolink video doorbell") and has one password to set.
 */
export function cameraPassword(credentials: Credential[] | null, cameraName: string): CameraPassword | undefined {
  const words = cameraName.toLowerCase().split(/[^a-z0-9]+/);
  for (const c of credentials ?? []) {
    const brand = c.name.split(/[^A-Za-z0-9]+/)[0];
    if (!brand || !words.includes(brand.toLowerCase())) continue;
    const passwords = c.fields.filter((f) => f.is_sensitive && f.scope !== 'user' && /password/i.test(f.key));
    if (passwords.length === 1) return { brand, key: passwords[0].key };
  }
  return undefined;
}
