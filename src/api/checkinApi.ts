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
