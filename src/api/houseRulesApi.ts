/**
 * House rules (jarvis-server `internal/modules/cc/house_rules.go`): plain sentences, each for
 * everyone or one person. On save Jarvis reads the sentence into a limit it checks before acting
 * (`enforced`) or keeps it as guidance; `reading` says how it read it. Any member lists them, only
 * a household admin adds and removes. The server has no edit: see `replaceHouseRule`.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

export interface HouseRule {
  id: string;
  text: string;
  /** Who it's for; null is everyone. */
  person_id: number | null;
  person_name: string | null;
  enforced: boolean;
  /** How Jarvis read it, as a sentence. */
  reading: string;
  /** What it checks; null when the rule is guidance only. */
  limit: { tools: string[]; actions?: string[]; device?: string; device_ids?: string[] } | null;
}

/** The server gives the model 60 s to read a rule, so a save waits longer than other requests. */
const SAVE_TIMEOUT_MS = 75000;

const base = (householdId: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(householdId)}/house-rules`;

const statusOf = (error: unknown) => (error as { response?: { status?: number } })?.response?.status;

/** The household's rules, or null from a server that doesn't have house rules yet. */
export const listHouseRules = async (householdId: string): Promise<HouseRule[] | null> => {
  try {
    return (await apiClient.get<{ rules: HouseRule[] }>(base(householdId))).data.rules ?? [];
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
};

export const addHouseRule = async (householdId: string, text: string, personId: number | null): Promise<HouseRule> =>
  (await apiClient.post<HouseRule>(base(householdId), { text, person_id: personId }, { timeout: SAVE_TIMEOUT_MS })).data;

/** Removes a rule; one that is already gone counts as removed. */
export const deleteHouseRule = async (householdId: string, id: string): Promise<void> => {
  try {
    await apiClient.delete(`${base(householdId)}/${encodeURIComponent(id)}`);
  } catch (error) {
    if (statusOf(error) !== 404) throw error;
  }
};
