/**
 * Jarvis speakers on the Devices tab (simple setup 5b, mockups PhoneDevices and PhoneSpeaker).
 * The admin web app's twins are `nodeTitle`, `nodeStatus` and `groupByRoom` in
 * jarvis-server `web/admin/src/lib/devices.ts`.
 */
import type { NodeInfo } from '../api/nodeApi';
import { isDesktopAgent } from './nodeKind';
import { formatLastSeen } from './serverTime';

/** The group for devices and speakers with no room. */
export const NO_ROOM = 'No room yet';

/** The household's speakers: its nodes without the desktop agents on computers. */
export const speakersOf = (nodes: NodeInfo[] | undefined): NodeInfo[] =>
  (nodes ?? []).filter((n) => !isDesktopAgent(n));

/** What a speaker is called on the Devices tab: its name, else "<room> speaker". */
export const speakerTitle = (n: Pick<NodeInfo, 'node_id' | 'room' | 'name'>): string =>
  n.name?.trim() || (n.room?.trim() ? `${n.room.trim()} speaker` : 'Unnamed speaker');

/** How a speaker is doing, as a sentence (the writing rules: a problem is a sentence). */
export const speakerStatus = (n: Pick<NodeInfo, 'online' | 'last_seen'>): string => {
  if (n.online) return 'Working';
  return n.last_seen ? `Offline. Last seen ${formatLastSeen(n.last_seen, false)}.` : 'Offline.';
};

/** The speaker's room, or null when it has none. */
export const speakerRoom = (n: Pick<NodeInfo, 'room'>): string | null => n.room?.trim() || null;
