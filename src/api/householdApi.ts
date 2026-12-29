import authApi from './authApi';

export interface HouseholdMember {
  user_id: number;
  username: string;
  /** Optional friendly name (jarvisd). Missing or null on older servers. */
  display_name?: string | null;
  email: string;
  role: string;
  /** Guest only: when their access ends (server time). */
  expires_at?: string | null;
  /** Guest only: the capability tags they may use (lights, music, ...). */
  scopes?: string[];
}

export interface InviteCode {
  id: number;
  code: string;
  default_role: string;
  max_uses: number | null;
  use_count: number;
  expires_at: string;
  revoked: boolean;
  created_at: string;
  /** The link a phone scans to join (jarvis://join?server=…&code=…): on the create answer only. */
  url?: string;
}

/** A role change; a guest also needs an end date (ISO) and scopes, any other role must omit them. */
export type MemberUpdate = { role: string; expires_at?: string; scopes?: string[] };

const auth = (accessToken: string) => ({ headers: { Authorization: `Bearer ${accessToken}` } });

/**
 * List the members of a household (jarvis-auth). Used by the People screen, to
 * populate "user"-type secret pickers and to resolve stored user-id secret
 * values back to display names.
 */
export const listHouseholdMembers = async (
  householdId: string,
  accessToken: string,
): Promise<HouseholdMember[]> => {
  const res = await authApi.get<HouseholdMember[]>(`/households/${householdId}/members`, auth(accessToken));
  return res.data;
};

export const updateMember = async (householdId: string, userId: number, body: MemberUpdate, accessToken: string) => {
  await authApi.patch(`/households/${householdId}/members/${userId}`, body, auth(accessToken));
};

export const removeMember = async (householdId: string, userId: number, accessToken: string) => {
  await authApi.delete(`/households/${householdId}/members/${userId}`, auth(accessToken));
};

export const listInvites = async (householdId: string, accessToken: string): Promise<InviteCode[]> => {
  const res = await authApi.get<InviteCode[]>(`/households/${householdId}/invites`, auth(accessToken));
  return res.data;
};

export const createInvite = async (
  householdId: string,
  body: { default_role: string; expires_in_days: number; max_uses?: number },
  accessToken: string,
): Promise<InviteCode> => {
  const res = await authApi.post<InviteCode>(`/households/${householdId}/invites`, body, auth(accessToken));
  return res.data;
};

export const revokeInvite = async (householdId: string, inviteId: number, accessToken: string) => {
  await authApi.delete(`/households/${householdId}/invites/${inviteId}`, auth(accessToken));
};

export const leaveHousehold = async (householdId: string, accessToken: string) => {
  await authApi.post(`/households/${householdId}/leave`, {}, auth(accessToken));
};
