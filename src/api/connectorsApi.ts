import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Connectors (jarvis-server docs/autonomy/ALWAYS-ON.md G7): the caller's own MCP servers, whose
 * tools Jarvis may use for them. jarvisd holds each key or sign-in and never sends it back.
 */
export interface ConnectorTool {
  name: string;
  description: string;
  /** The server's own hint that the tool changes nothing. */
  read_only: boolean;
  on: boolean;
  /** The check-in calls it every hour (only when checkin_ok). */
  checkin: boolean;
  /** It only reads and needs nothing filled in, so the check-in may call it. */
  checkin_ok: boolean;
}

export interface Connector {
  id: string;
  name: string;
  url: string;
  auth: 'none' | 'key' | 'oauth';
  has_key: boolean;
  /** False for an OAuth connector until its sign-in finishes. */
  signed_in: boolean;
  tools: ConnectorTool[];
  /** Why the last listing failed ('' when it didn't). */
  last_error: string;
  created_at: string;
}

export interface ConnectorList {
  connectors: Connector[];
  /** Set when the chat model is small and many tools are on. */
  model_warning: string;
}

const base = (hh: string): string => {
  const url = getCommandCenterUrl();
  if (!url) throw new Error('Command center service not available');
  return `${url}/api/v0/mobile/household/${encodeURIComponent(hh)}/connectors`;
};

export const listConnectors = async (hh: string): Promise<ConnectorList> =>
  (await apiClient.get<ConnectorList>(base(hh))).data;

/** Connects and lists the server's tools; one that asks for a sign-in comes back as auth 'oauth', not signed in. */
export const addConnector = async (hh: string, body: { name: string; url: string; key?: string }): Promise<Connector> =>
  (await apiClient.post<Connector>(base(hh), body)).data;

export const removeConnector = async (hh: string, id: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/${encodeURIComponent(id)}`);
};

export const refreshConnector = async (hh: string, id: string): Promise<Connector> =>
  (await apiClient.post<Connector>(`${base(hh)}/${encodeURIComponent(id)}/refresh`)).data;

/** Switches a tool on or off for chat, or in or out of the member's check-in. */
export const switchConnectorTool = async (
  hh: string,
  id: string,
  name: string,
  change: { on: boolean } | { checkin: boolean },
): Promise<Connector> =>
  (await apiClient.put<Connector>(`${base(hh)}/${encodeURIComponent(id)}/tools`, { name, ...change })).data;

/**
 * The provider's sign-in address; with app set, jarvisd ends the sign-in on jarvis://auth-complete.
 * A server that doesn't let Jarvis register itself answers 409 connector_no_registration with the
 * callback_url to give the provider; the client id (and secret) the member made there go in client.
 */
export const connectorSignIn = async (
  hh: string,
  id: string,
  client?: { client_id: string; client_secret?: string },
): Promise<string> =>
  (await apiClient.post<{ authorize_url: string }>(`${base(hh)}/${encodeURIComponent(id)}/sign-in`, { app: true, ...client }))
    .data.authorize_url;
