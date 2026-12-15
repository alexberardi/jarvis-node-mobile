/**
 * The live view of an errand working in Jarvis's own browser (jarvis-server ALWAYS-ON.md G5,
 * decision 3): its frames and who watches, over SSE; taking it over, input and handing it back.
 *
 * Streams with XMLHttpRequest, as the chat does: React Native's fetch can't read a stream.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient, { getCurrentAccessToken, refreshAuthToken } from './apiClient';

export interface LiveViewer {
  user_id: number;
  name: string;
  /** A household admin watching another member's errand. */
  admin: boolean;
}

export interface LiveState {
  watchers: LiveViewer[];
  held_by: LiveViewer | null;
}

export type LiveEvent =
  | { kind: 'frame'; jpeg: string; width: number; height: number }
  | ({ kind: 'state' } & LiveState)
  | { kind: 'end' };

/** One input from whoever has taken the page over; x and y are in the page's CSS pixels. */
export type LiveInput =
  | { op: 'mouse_down' | 'mouse_up'; x: number; y: number }
  | { op: 'wheel'; x: number; y: number; delta_x: number; delta_y: number }
  | { op: 'text'; text: string }
  | { op: 'key'; key: string };

const path = (hh: string, id: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/tasks/errand/${encodeURIComponent(id)}/live`;

// XHR keeps the whole response in responseText; frames are big, so the stream starts over past
// this (the server sends the last frame and the watchers again to a new watcher).
const RECONNECT_AFTER = 4 * 1024 * 1024;

export class LiveError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** parseSSE splits complete events off text; the rest is an event still arriving. */
export const parseSSE = (text: string): { events: LiveEvent[]; rest: string } => {
  const blocks = text.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: LiveEvent[] = [];
  for (const block of blocks) {
    let name = '';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) name = line.slice(7);
      else if (line.startsWith('data: ')) data += line.slice(6);
    }
    if (name !== 'frame' && name !== 'state' && name !== 'end') continue;
    try {
      events.push({ kind: name, ...JSON.parse(data || '{}') } as LiveEvent);
    } catch {
      // a malformed event: skip it
    }
  }
  return { events, rest };
};

const detailOf = (body: string, fallback: string): string => {
  try {
    const d = JSON.parse(body)?.detail;
    return typeof d === 'string' && d ? d : fallback;
  } catch {
    return fallback;
  }
};

/**
 * streamLive watches the errand's page until it ends (resolves) or signal aborts (resolves);
 * a refused or broken stream rejects with a LiveError.
 */
export const streamLive = (
  hh: string,
  id: string,
  onEvent: (e: LiveEvent) => void,
  signal: AbortSignal,
): Promise<void> =>
  new Promise((resolve, reject) => {
    let ended = false;
    const open = (refreshed: boolean) => {
      if (signal.aborted) return resolve();
      const xhr = new XMLHttpRequest();
      let seen = 0;
      let pending = '';
      let restart = false;
      const onAbort = () => xhr.abort();
      signal.addEventListener('abort', onAbort);
      const feed = () => {
        pending += xhr.responseText.slice(seen);
        seen = xhr.responseText.length;
        const { events, rest } = parseSSE(pending);
        pending = rest;
        for (const e of events) {
          if (e.kind === 'end') ended = true;
          onEvent(e);
        }
        if (!ended && seen > RECONNECT_AFTER) {
          restart = true;
          xhr.abort();
        }
      };
      xhr.open('GET', path(hh, id));
      const token = getCurrentAccessToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      xhr.onprogress = () => {
        if (xhr.status === 200) feed();
      };
      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        if (xhr.status === 401 && !refreshed) {
          refreshAuthToken()
            .then((t) => (t ? open(true) : reject(new LiveError(401, 'Signed out.'))))
            .catch(() => reject(new LiveError(401, 'Signed out.')));
          return;
        }
        if (xhr.status !== 200) {
          reject(new LiveError(xhr.status, detailOf(xhr.responseText, "Couldn't open the live view.")));
          return;
        }
        feed();
        resolve();
      };
      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new LiveError(0, 'The live view lost its connection.'));
      };
      xhr.onabort = () => {
        signal.removeEventListener('abort', onAbort);
        if (restart && !signal.aborted) open(false);
        else resolve();
      };
      xhr.send();
    };
    open(false);
  });

/** liveControl takes the page over, hands it back (reporting whether the errand carried on) or sends input. */
export const liveControl = async (
  hh: string,
  id: string,
  body: { op: 'take_over' | 'hand_back' } | LiveInput,
): Promise<{ resumed?: boolean }> => (await apiClient.post<{ resumed?: boolean }>(path(hh, id), body)).data;
