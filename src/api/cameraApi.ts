import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

export interface CameraInfo {
  device_id: string;
  entity_id: string;
  name: string;
  protocol: string | null;
  cloud_id: string | null;
  room_name: string | null;
  is_streaming: boolean;
}

export interface StartStreamParams {
  protocols?: string;
}

export interface StartStreamResponse {
  stream_name: string;
  hls_url: string;
}

export const listCameras = async (householdId: string): Promise<CameraInfo[]> => {
  const res = await apiClient.get<CameraInfo[]>(
    `${getCommandCenterUrl()}/api/v0/households/${householdId}/cameras`,
  );
  return res.data;
};

export const startCameraStream = async (
  householdId: string,
  deviceId: string,
  params?: StartStreamParams,
): Promise<StartStreamResponse> => {
  const res = await apiClient.post<StartStreamResponse>(
    `${getCommandCenterUrl()}/api/v0/households/${householdId}/cameras/${deviceId}/stream`,
    params ?? {},
    { timeout: 20000 }, // 20s: 10s MQTT credential fetch + go2rtc registration
  );
  return res.data;
};

export const stopCameraStream = async (
  householdId: string,
  deviceId: string,
): Promise<void> => {
  await apiClient.delete(
    `${getCommandCenterUrl()}/api/v0/households/${householdId}/cameras/${deviceId}/stream`,
  );
};

export const getCameraStreamUrl = (streamName: string, path: string): string => {
  return `${getCommandCenterUrl()}/api/v0/cameras/stream/${streamName}/${path}`;
};

/**
 * startCameraWebRTC posts a WebRTC offer (WHEP, RFC 9725; jarvis-server docs/cc/camera-webrtc.md
 * D2) and returns cc's answer and the session's URL, for stopCameraWebRTC.
 */
export const startCameraWebRTC = async (
  householdId: string,
  deviceId: string,
  offer: string,
): Promise<{ answer: string; session: string }> => {
  const cc = getCommandCenterUrl();
  const res = await apiClient.post<string>(
    `${cc}/api/v0/households/${encodeURIComponent(householdId)}/cameras/${encodeURIComponent(deviceId)}/webrtc`,
    offer,
    {
      headers: { 'Content-Type': 'application/sdp' },
      responseType: 'text',
      // The answer is SDP text; an error is cc's JSON {detail}.
      transformResponse: (d: string, h) =>
        String(h?.['content-type'] ?? '').includes('json') ? JSON.parse(d) : d,
      timeout: 30000, // a package camera asks its node for the stream first
    },
  );
  const location = String(res.headers.location ?? '');
  if (!location.startsWith('/api/v0/cameras/webrtc/')) {
    throw new Error('The server did not return a live view session.');
  }
  return { answer: res.data, session: `${cc}${location}` };
};

export const stopCameraWebRTC = async (session: string): Promise<void> => {
  await apiClient.delete(session);
};
