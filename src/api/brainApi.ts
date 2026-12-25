import { getServiceConfig } from '../config/serviceConfig';
import apiClient from './apiClient';

/** The live brain's outage (jarvis-server SIMPLE-SETUP N7): kind key (revoked), credit, unreachable or error. */
export interface BrainProblem {
  kind: 'key' | 'credit' | 'unreachable' | 'error';
  /** The cloud card's name; absent for another computer. */
  provider?: string;
  company?: string;
  billing_url?: string;
  /** The problem in plain words. */
  reason: string;
  since: string;
}

/**
 * The brain problem from the web app's `GET /api/setup/state`, or null when the brain works.
 * jarvisd sends it to the superuser only (whoever set Jarvis up); everyone else gets the reduced
 * view, so null. Null too on a server that lists no web app.
 */
export const getBrainProblem = async (): Promise<BrainProblem | null> => {
  const { adminUrl } = getServiceConfig();
  if (!adminUrl) return null;
  const res = await apiClient.get<{ brain_problem?: BrainProblem }>(`${adminUrl}/api/setup/state`, {
    timeout: 10000,
  });
  return res.data.brain_problem ?? null;
};

/** The web app's Brain page, where a different brain is picked: the phone has none. */
export const brainPageUrl = (): string | null => {
  const { adminUrl } = getServiceConfig();
  return adminUrl ? `${adminUrl}/admin/brain` : null;
};
