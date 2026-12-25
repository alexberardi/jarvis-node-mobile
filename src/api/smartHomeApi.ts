import { getCommandCenterUrl } from '../config/serviceConfig';
import {
  Room,
  RoomCreateRequest,
  DeviceImportItem,
  DeviceListItem,
  DeviceListPollResponse,
  DeviceScanPollResponse,
  DeviceState,
  LANDevice,
  ConfigPushRequest,
  RoomUpdateRequest,
} from '../types/SmartHome';
import apiClient from './apiClient';

const getBaseUrl = () => getCommandCenterUrl();

// =============================================================================
// Rooms
// =============================================================================

export const listRooms = async (
  householdId: string,
): Promise<Room[]> => {
  const res = await apiClient.get<Room[]>(
    `${getBaseUrl()}/api/v0/households/${householdId}/rooms`,
  );
  return res.data;
};

export const createRoom = async (
  householdId: string,
  room: RoomCreateRequest,
): Promise<Room> => {
  const res = await apiClient.post<Room>(
    `${getBaseUrl()}/api/v0/households/${householdId}/rooms`,
    room,
  );
  return res.data;
};

export const updateRoom = async (
  householdId: string,
  roomId: string,
  data: RoomUpdateRequest,
): Promise<Room> => {
  const res = await apiClient.patch<Room>(
    `${getBaseUrl()}/api/v0/households/${householdId}/rooms/${roomId}`,
    data,
  );
  return res.data;
};

export const deleteRoom = async (
  householdId: string,
  roomId: string,
): Promise<void> => {
  await apiClient.delete(
    `${getBaseUrl()}/api/v0/households/${householdId}/rooms/${roomId}`,
  );
};

// =============================================================================
// Devices
// =============================================================================

export const listDevices = async (
  householdId: string,
  filters?: { room_id?: string; domain?: string; source?: string },
): Promise<DeviceListItem[]> => {
  const res = await apiClient.get<DeviceListItem[]>(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices`,
    { params: filters },
  );
  return res.data;
};

export const updateDevice = async (
  householdId: string,
  deviceId: string,
  data: { name?: string; room_id?: string | null },
): Promise<DeviceListItem> => {
  const res = await apiClient.patch<DeviceListItem>(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices/${deviceId}`,
    data,
  );
  return res.data;
};

export const deleteDevice = async (
  householdId: string,
  deviceId: string,
): Promise<void> => {
  await apiClient.delete(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices/${deviceId}`,
  );
};

export const importDevices = async (
  householdId: string,
  devices: DeviceImportItem[],
  /** The node that found them, which then controls them. */
  nodeId?: string,
): Promise<{ created: number; updated: number }> => {
  const res = await apiClient.post<{ created: number; updated: number }>(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices/import`,
    nodeId ? { node_id: nodeId, devices } : { devices },
    { timeout: 30000 },
  );
  return res.data;
};

// =============================================================================
// Device Control (synchronous: mobile -> CC -> MQTT -> node -> result -> mobile)
// =============================================================================

export interface InputRequest {
  type: 'pin' | 'text' | 'confirm';
  prompt: string;
  session_id: string;
  follow_up_action: string;
}

export interface DeviceControlResponse {
  success: boolean;
  entity_id: string;
  action: string;
  error: string | null;
  input_required?: InputRequest;
}

export const controlDevice = async (
  householdId: string,
  deviceId: string,
  action: string,
  data?: Record<string, unknown>,
): Promise<DeviceControlResponse> => {
  const url = `${getBaseUrl()}/api/v0/households/${householdId}/devices/${deviceId}/control`;
  console.log('[controlDevice] POST', url, 'action=', action);
  try {
    const res = await apiClient.post<DeviceControlResponse>(
      url,
      { action, data },
      { timeout: 15000 },
    );
    console.log('[controlDevice] response:', JSON.stringify(res.data));
    return res.data;
  } catch (err: any) {
    console.error('[controlDevice] ERROR:', err?.message, err?.response?.status, err?.response?.data);
    throw err;
  }
};

// =============================================================================
// Device State (mobile -> CC -> MQTT -> node -> CC -> mobile)
// =============================================================================

export const getDeviceState = async (
  householdId: string,
  deviceId: string,
): Promise<DeviceState> => {
  const res = await apiClient.get<DeviceState>(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices/${deviceId}/state`,
    { timeout: 15000 }, // 15s for 10s MQTT wait + overhead
  );
  return res.data;
};

// =============================================================================
// Device Scan (user-driven: mobile -> CC -> MQTT -> node -> CC -> mobile)
// =============================================================================

export const requestDeviceScan = async (
  nodeId: string,
): Promise<{ id: string; status: string }> => {
  const res = await apiClient.post<{ id: string; status: string }>(
    `${getBaseUrl()}/api/v0/nodes/${nodeId}/device-scan/request`,
  );
  return res.data;
};

export const pollDeviceScan = async (
  nodeId: string,
  requestId: string,
): Promise<DeviceScanPollResponse> => {
  const res = await apiClient.get<DeviceScanPollResponse>(
    `${getBaseUrl()}/api/v0/nodes/${nodeId}/device-scan/${requestId}`,
  );
  return res.data;
};

// =============================================================================
// What Jarvis hears on its Wi-Fi ("Add to your home")
// =============================================================================

/** Takes about 4 s: jarvisd listens for announcements. `error` is set when it couldn't listen. */
export const listLANDevices = async (
  householdId: string,
): Promise<{ devices: LANDevice[]; error?: string }> => {
  const res = await apiClient.get<{ devices: LANDevice[]; error?: string }>(
    `${getBaseUrl()}/api/v0/households/${encodeURIComponent(householdId)}/lan-devices`,
    { timeout: 20000 },
  );
  return res.data;
};

// =============================================================================
// Smart Home Config (device manager + primary node)
// =============================================================================

export interface NodeOption {
  node_id: string;
  room: string | null;
  online: boolean;
  last_seen: string | null;
  /** "desktop" for a computer; null for a Pi. Missing from servers before jarvis-server #176. */
  node_kind?: string | null;
  /** Registered name (a computer's name; see nodeDisplayName). Missing from servers before jarvis-server #177. */
  name?: string | null;
}

export interface SmartHomeConfig {
  device_manager: string;
  primary_node_id: string;
  use_external_devices: boolean;
  nodes: NodeOption[];
}

export const getSmartHomeConfig = async (
  householdId: string,
): Promise<SmartHomeConfig> => {
  const res = await apiClient.get<SmartHomeConfig>(
    `${getBaseUrl()}/api/v0/households/${householdId}/smart-home/config`,
  );
  return res.data;
};

export const updateSmartHomeConfig = async (
  householdId: string,
  updates: { device_manager?: string; primary_node_id?: string; use_external_devices?: boolean },
): Promise<{ device_manager: string; primary_node_id: string; use_external_devices: boolean }> => {
  const res = await apiClient.put(
    `${getBaseUrl()}/api/v0/households/${householdId}/smart-home/config`,
    updates,
  );
  return res.data;
};

// =============================================================================
// Device List (external devices via MQTT: mobile → CC → MQTT → node → CC → mobile)
// =============================================================================

export const requestDeviceList = async (
  nodeId: string,
): Promise<{ id: string; status: string }> => {
  const res = await apiClient.post<{ id: string; status: string }>(
    `${getBaseUrl()}/api/v0/nodes/${nodeId}/device-list/request`,
  );
  return res.data;
};

export const pollDeviceList = async (
  nodeId: string,
  requestId: string,
): Promise<DeviceListPollResponse> => {
  const res = await apiClient.get<DeviceListPollResponse>(
    `${getBaseUrl()}/api/v0/nodes/${nodeId}/device-list/${requestId}`,
  );
  return res.data;
};

// =============================================================================
// External Device Control (non-persisted devices via MQTT)
// =============================================================================

export const controlExternalDevice = async (
  householdId: string,
  entityId: string,
  action: string,
  source: string,
  data?: {
    protocol?: string;
    cloud_id?: string;
    model?: string;
    local_ip?: string;
    mac_address?: string;
    [key: string]: unknown;
  },
): Promise<DeviceControlResponse> => {
  const res = await apiClient.post<DeviceControlResponse>(
    `${getBaseUrl()}/api/v0/households/${householdId}/devices/control-external`,
    { entity_id: entityId, action, source, ...data },
    { timeout: 15000 },
  );
  return res.data;
};

// =============================================================================
// Config Push (encrypted relay to node)
// =============================================================================

export const pushConfigToNode = async (
  nodeId: string,
  config: ConfigPushRequest,
): Promise<{ id: string; status: string }> => {
  const res = await apiClient.post(
    `${getBaseUrl()}/api/v0/nodes/${nodeId}/config/push`,
    config,
  );
  return res.data;
};
