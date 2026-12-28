/**
 * The member's past chat conversations (jarvis-server internal/modules/cc/conversations.go): a
 * list, newest activity first, and one conversation read-only. Only the member can read them.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';
import type { ChatMessage } from './chatApi';
import type { ThreadMessage } from './threadApi';
import { parseServerTimestamp } from '../utils/serverTime';

export interface ConversationSummary {
  id: string;
  node_id: string | null;
  first_user_text: string;
  started_at: string;
  last_at: string;
  /** Still the member's live conversation: the chat can continue it. */
  open: boolean;
}

export interface ConversationsPage {
  conversations: ConversationSummary[];
  /** Pass as `before` for the next page; null on the last page. */
  next_before: number | null;
}

/** Tools the conversation's node gained or lost since it started (display names). */
export interface ToolsChanged {
  added: string[];
  removed: string[];
}

export interface ConversationDetail {
  id: string;
  /** Oldest first. */
  messages: ThreadMessage[];
  open: boolean;
  tools_changed?: ToolsChanged;
}

const base = (householdId: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(householdId)}/conversations`;

export const listConversations = async (
  householdId: string,
  before?: number | null,
  limit = 20,
): Promise<ConversationsPage> => {
  const res = await apiClient.get<ConversationsPage>(base(householdId), {
    params: { limit, ...(before ? { before } : {}) },
  });
  return res.data;
};

export const getConversation = async (householdId: string, id: string): Promise<ConversationDetail> => {
  const res = await apiClient.get<ConversationDetail>(`${base(householdId)}/${encodeURIComponent(id)}`);
  return res.data;
};

/** A stored message as a chat bubble. */
export const toChatMessage = (m: ThreadMessage): ChatMessage => ({
  id: `t${m.id}`,
  role: m.role,
  content: m.text,
  timestamp: parseServerTimestamp(m.created_at) ?? 0,
});

const names = (list: string[]) =>
  list.length <= 2 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;

/** One line: "Get calendar events was added. Start a new conversation to use it." */
export const toolsChangedNotice = (tc: ToolsChanged | null | undefined): string | null => {
  if (!tc) return null;
  const many = (l: string[]) => l.length > 1;
  if (tc.added.length) {
    return `${names(tc.added)} ${many(tc.added) ? 'were' : 'was'} added. Start a new conversation to use ${many(tc.added) ? 'them' : 'it'}.`;
  }
  if (tc.removed.length) {
    return `${names(tc.removed)} ${many(tc.removed) ? 'were' : 'was'} removed. Start a new conversation to catch up.`;
  }
  return null;
};
