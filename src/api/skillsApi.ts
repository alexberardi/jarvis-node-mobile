import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Skills (jarvis-server docs/autonomy/SKILLS-AND-MCP-SERVER.md S1–S6): a member's own ways of
 * getting things done, in plain words, made in chat. Saved ones run when an ask fits them;
 * drafts wait for Save. One shared with the household anyone can use, as themselves.
 */
export interface SkillMissing {
  what: string;
  why: string;
}

export interface Skill {
  id: string;
  name: string;
  aliases: string[];
  when_to_use: string;
  examples: string[];
  instructions: string;
  /** Set on a draft that needs a tool the member doesn't have: it can't be saved. */
  missing: SkillMissing[];
  visibility: 'private' | 'household';
  /** "May send to others": its runs may email, text or post to other people without asking. */
  may_send: boolean;
  saved: boolean;
  owner_user_id: number;
  /** The owner's name, on someone else's shared skill. */
  owner_name?: string;
  mine: boolean;
  can_edit: boolean;
  created_at: string;
  updated_at: string;
}

export interface SkillList {
  skills: Skill[];
  drafts: Skill[];
}

export type SkillChange = Partial<Pick<Skill, 'name' | 'aliases' | 'when_to_use' | 'examples' | 'instructions' | 'visibility' | 'may_send' | 'saved'>>;

const base = (hh: string): string => {
  const url = getCommandCenterUrl();
  if (!url) throw new Error('Command center service not available');
  return `${url}/api/v0/mobile/household/${encodeURIComponent(hh)}/skills`;
};

export const listSkills = async (hh: string): Promise<SkillList> => (await apiClient.get<SkillList>(base(hh))).data;

export const updateSkill = async (hh: string, id: string, change: SkillChange): Promise<Skill> =>
  (await apiClient.put<Skill>(`${base(hh)}/${encodeURIComponent(id)}`, change)).data;

export const deleteSkill = async (hh: string, id: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(id)}`);
};

/** Jarvis rewrites the skill for the described change; nothing is saved until updateSkill. */
export const reviseSkill = async (hh: string, id: string, change: string): Promise<Skill> =>
  (await apiClient.post<Skill>(`${base(hh)}/${encodeURIComponent(id)}/revise`, { change })).data;

/** One real run as the caller (Try it; the first example when request is empty); what happens follows in their thread. */
export const trySkill = async (hh: string, id: string, request?: string): Promise<{ request: string; message: string }> =>
  (await apiClient.post<{ request: string; message: string }>(`${base(hh)}/${encodeURIComponent(id)}/try`, { request: request ?? '' })).data;
