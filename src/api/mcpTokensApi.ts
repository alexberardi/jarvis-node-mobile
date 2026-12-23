import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Access tokens for Jarvis as an MCP server (jarvis-server docs/autonomy/SKILLS-AND-MCP-SERVER.md
 * M3): each acts as the caller in one household. jarvisd keeps only a hash; the token comes back
 * once, when it is made.
 */
export interface MCPToken {
  id: string;
  name: string;
  created_at: string;
  /** null: never expires. */
  expires_at: string | null;
  /** null: never used. */
  last_used_at: string | null;
}

export interface NewMCPToken extends MCPToken {
  /** Shown once. */
  token: string;
}

const ccUrl = (): string => {
  const url = getCommandCenterUrl();
  if (!url) throw new Error('Command center service not available');
  return url;
};

const base = (hh: string): string => `${ccUrl()}/api/v0/mobile/household/${encodeURIComponent(hh)}/mcp-tokens`;

/** Jarvis's MCP endpoint, at the address this app reaches jarvisd on. */
export const mcpUrl = (): string => `${ccUrl()}/api/v0/mcp`;

export const listMCPTokens = async (hh: string): Promise<MCPToken[]> =>
  (await apiClient.get<{ tokens: MCPToken[] }>(base(hh))).data.tokens;

/** expiresInDays: 0 (never), 30 or 90. */
export const createMCPToken = async (hh: string, name: string, expiresInDays: 0 | 30 | 90): Promise<NewMCPToken> =>
  (await apiClient.post<NewMCPToken>(base(hh), { name, expires_in_days: expiresInDays })).data;

export const revokeMCPToken = async (hh: string, id: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(id)}`);
};
