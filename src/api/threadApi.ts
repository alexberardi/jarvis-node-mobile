/**
 * The member's stored thread with Jarvis (server docs/autonomy/ALWAYS-ON.md G3): chat, voice and
 * chat-app turns, and Jarvis's cards addressed to them. Only the member can read it.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

export interface ThreadMessage {
  id: number;
  role: 'user' | 'assistant';
  source: 'chat' | 'channel' | 'voice' | 'inbox';
  text: string;
  /** Jarvis's card: open it for its buttons. */
  inbox_item_id: string | null;
  category: string;
  created_at: string;
}

export interface ThreadPage {
  messages: ThreadMessage[];
  retention_days: number;
}

/** A page of the caller's thread, oldest first: the newest, or those before `before`. */
export const getThread = async (
  householdId: string,
  before?: number,
  limit = 50,
): Promise<ThreadPage> => {
  const res = await apiClient.get<ThreadPage>(
    `${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(householdId)}/thread`,
    { params: { limit, ...(before ? { before } : {}) } },
  );
  return res.data;
};
