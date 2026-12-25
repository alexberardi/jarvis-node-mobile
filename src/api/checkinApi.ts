import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * The caller's own check-in in a household (jarvis-server docs/autonomy/ALWAYS-ON.md G1): the
 * sources Jarvis reads every hour inside their hours, for urgent pushes, the morning brief, reply
 * drafts and deadline reminders. Off until a source is on.
 */
export interface Checkin {
  /** Item kinds: email, event (calendar), connector. */
  sources: string[];
  start_hour: number;
  end_hour: number;
}

const url = (hh: string): string => {
  const cc = getCommandCenterUrl();
  if (!cc) throw new Error('Command center service not available');
  return `${cc}/api/v0/mobile/household/${encodeURIComponent(hh)}/checkin`;
};

export const getCheckin = async (hh: string): Promise<Checkin> => (await apiClient.get<Checkin>(url(hh))).data;

export const putCheckin = async (hh: string, c: Checkin): Promise<Checkin> => (await apiClient.put<Checkin>(url(hh), c)).data;

/** One line of the check-in digest. No mail snippet on purpose: that text is untrusted. */
export interface CheckinDigestItem {
  id: number;
  kind: string;
  title: string;
  sender: string;
  why: string;
  when: string;
  /** Jarvis drafted a reply (it waits in the inbox). */
  drafted: boolean;
  /** RFC 3339, a reminder still to come. */
  remind_at?: string;
}

/** The caller's latest check-in (last 24 h), grouped as the screen shows it. */
export interface CheckinDigest {
  needs_you: CheckinDigestItem[];
  good_to_know: CheckinDigestItem[];
  /** How many items it set aside. */
  filed: number;
  brief_at: string | null;
}

/** The digest, or null on a server that has none yet (404). */
export const getCheckinDigest = async (hh: string): Promise<CheckinDigest | null> => {
  try {
    return (await apiClient.get<CheckinDigest>(`${url(hh)}/digest`)).data;
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 404) return null;
    throw err;
  }
};
