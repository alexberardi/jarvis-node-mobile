import { getServiceConfig } from '../config/serviceConfig';
import apiClient from './apiClient';

/**
 * Whether the server is running, from the config service the app was pointed at (jarvisd
 * `internal/modules/config`): `GET /health` (its version) and `GET /services/health` (each
 * part it knows, probed now). Neither needs a sign-in. The update check itself is on the
 * admin's superuser `/api`, which jarvisd serves on its own port only and the phone has no
 * address for, so Updates and health sends that to the web app.
 */
export interface ServerHealth {
  version: string;
  /** Each part's probe, by name ("jarvis-auth", "jarvis-tts"…). */
  services: Record<string, { healthy: boolean; error: string | null }>;
  healthyCount: number;
  totalCount: number;
}

/** The config service's URL, or null when the app has none (a cloud config). */
export const configServiceUrl = (): string | null => getServiceConfig().configServiceUrl || null;

export const getServerHealth = async (): Promise<ServerHealth> => {
  const url = configServiceUrl();
  if (!url) throw new Error('No server address');
  const [info, all] = await Promise.all([
    apiClient.get<{ status: string; version?: string }>(`${url}/health`),
    apiClient.get<{
      services: Record<string, { healthy: boolean; error: string | null }>;
      healthy_count: number;
      total_count: number;
    }>(`${url}/services/health`),
  ]);
  return {
    version: info.data.version ?? '',
    services: all.data.services ?? {},
    healthyCount: all.data.healthy_count ?? 0,
    totalCount: all.data.total_count ?? 0,
  };
};
