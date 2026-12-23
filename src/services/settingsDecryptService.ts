import { aesGcmDecrypt } from 'jarvis-crypto';

import { getK2 } from './k2Service';
import type { AuthenticationConfig } from '../types/SmartHome';

export interface CommandSecretEntry {
  key: string;
  scope: string;
  description: string;
  value_type: string;
  required: boolean;
  is_sensitive: boolean;
  is_set: boolean;
  value?: string;
  friendly_name?: string;
  enum_values?: string[];
  presets?: Record<string, Record<string, string>>;
  /** SDK condition: show only when every named field has one of the listed values. */
  show_when?: Record<string, string[]>;
}

export interface CommandParameterEntry {
  name: string;
  type: string;        // 'str', 'int', 'float', 'bool', 'array', 'datetime', etc.
  description: string | null;
  required: boolean;
  default_value: string | null;
  enum_values: string[] | null;
  // Hint to pre-populate this param from a live source instead of free text:
  // 'devices', 'devices:<domain>', 'rooms', 'news_categories'. Null = none.
  options_source?: string | null;
}

/**
 * One LLM-bypass pattern declared by a command. Surfaced in the
 * "Inspect fast-paths" screen so users can disable individual patterns
 * when two installed packages collide on the same phrasing.
 */
export interface FastPathEntry {
  id: string;            // stable across pkg versions (e.g. "weather.current")
  description: string;   // what disabling this pattern would do
  example: string;       // representative spoken phrase
  enabled: boolean;      // computed from node-side disabled list
}

export interface CommandSettingsEntry {
  command_name: string;
  description: string;
  secrets: CommandSecretEntry[];
  associated_service?: string;
  setup_guide?: string;
  authentication?: AuthenticationConfig;
  enabled?: boolean;
  parameters?: CommandParameterEntry[];
  fast_paths?: FastPathEntry[];
  /** Present for a command that shares context with phone call plans (a calendar's
   * availability, a loyalty number): whether it shares (the "Share with phone calls" switch,
   * on by default) and what it shares, in the command's words. Absent: nothing to switch. */
  call_context?: { enabled: boolean; description?: string };
  /** Field tags from the node when third-party property access failed
   * (e.g. `required_secrets`, `parameters`). Surface a configuration-error
   * badge in the UI when non-empty. */
  _errors?: string[];
}

export interface AgentScheduleEntry {
  interval_seconds: number;
  run_on_startup: boolean;
}

export interface AgentEntry {
  agent_name: string;
  description: string;
  enabled: boolean;
  schedule: AgentScheduleEntry;
  /** A daemon, not a scheduled agent: the node starts it once and keeps it running, so
   * `schedule` means nothing. */
  daemon?: boolean;
  associated_service?: string;
  /** Optional for back-compat with older node snapshots; newer nodes always
   * include this (even if empty). When the agent declares preferences via
   * required_secrets (e.g. NOTIFICATION_FILTER), they show up here. */
  secrets?: CommandSecretEntry[];
  _errors?: string[];
  /** Set by the node scheduler when an agent throws on 3 consecutive runs.
   * `enabled` will be false; this string explains why. Cleared when the
   * user manually re-enables. */
  auto_disabled_reason?: string;
  /** Set by the node when the agent's required secrets aren't configured.
   * The agent is listed (not hidden) so the user can fix it from this card;
   * the scheduler won't run it until the secrets are set. */
  unconfigured?: boolean;
  /** Secret keys the node reported missing for an unconfigured agent. */
  missing_secrets?: string[];
}

export interface DeviceFamilyEntry {
  family_name: string;
  friendly_name: string;
  description: string;
  connection_type: 'lan' | 'cloud' | 'hybrid';
  supported_domains: string[];
  secrets: CommandSecretEntry[];
  authentication?: AuthenticationConfig;
  is_configured: boolean;
  setup_guide?: string;
  is_custom?: boolean;
  _errors?: string[];
}

export interface DeviceManagerEntry {
  manager_name: string;
  friendly_name: string;
  description: string;
  can_edit_devices: boolean;
  is_available: boolean;
  secrets: CommandSecretEntry[];
  authentication?: AuthenticationConfig;
  _errors?: string[];
}

export interface NodeHardwareInfo {
  hat_detected?: boolean;
  led_chain_available?: boolean;
  button_available?: boolean;
  audio_card?: string | null;
  is_muted?: boolean;
}

export interface NodeConfigSnapshot {
  wake_word_threshold?: number;
  /** The Go node reports it; the Python node never has. */
  wake_word_threshold_auto?: boolean;
  silence_threshold?: number;
  silence_duration?: number;
  min_record_seconds?: number;
  max_record_seconds?: number;
  barge_in_enabled?: boolean;
  wake_ack_audio_enabled?: boolean;
  follow_up_listen_seconds?: number;
  follow_up_silence_duration?: number;
  follow_up_min_record_after_onset_secs?: number;
  follow_up_min_speech_secs?: number;
  volume_percent?: number;
  // Operator-tunable node knobs read by the node runtime (jarvis-node-setup
  // #24/#34/#35) but previously unsurfaced in the app. Optional for back-compat
  // with snapshots from nodes that predate these keys.
  wake_word_model?: string;
  not_for_me_quiet_seconds?: number;
  audio_output_device?: string;
  mic_sample_rate?: number;
  led_enabled?: boolean;
  led_brightness_percent?: number;
  // Maintenance-restart knobs. Daily restart at a quiet hour clears
  // allocator + library-internal cache growth that no in-process GC
  // reaches; the RSS ceiling is the emergency-stop fallback. See
  // services/maintenance_restart_service.py on the node side.
  maintenance_restart_enabled?: boolean;
  maintenance_restart_at_time?: string; // "HH:MM" 24-h, node-local time
  maintenance_restart_rss_ceiling_mb?: number; // 0 = ceiling disabled
  // PR #40 consent gates (node-setup >= 0.1.137). Read-only state here —
  // writes go through the K2-encrypted config push (config_type
  // "node_config"), NOT the plaintext node-config channel. Absence of
  // these keys = the node predates the feature; hide the controls.
  allow_updates?: boolean;
  wake_word_model_autodownload_enabled?: boolean;
  release_track?: string; // "stable" | "dev"
  hardware?: NodeHardwareInfo;
}

export interface SettingsSnapshot {
  schema_version: number;
  commands_schema_version: number;
  commands: CommandSettingsEntry[];
  agents?: AgentEntry[];
  device_families?: DeviceFamilyEntry[];
  device_managers?: DeviceManagerEntry[];
  node_config?: NodeConfigSnapshot;
}

/**
 * Base64url-decode a string to raw bytes, then re-encode as UTF-8 string.
 * Used to reverse the node's base64url(JSON) encoding.
 */
function base64UrlDecode(str: string): string {
  let padded = str;
  const padding = (4 - (str.length % 4)) % 4;
  padded += '='.repeat(padding);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  return binary;
}

/**
 * Thrown when a node's K2 key isn't on this device — typically because
 * the node was provisioned on a different device. Distinct from a true
 * decryption failure so callers can render a "no access" UI instead of
 * a generic error.
 */
export class MissingK2KeyError extends Error {
  readonly nodeId: string;
  constructor(nodeId: string) {
    super(`No K2 key on this device for node ${nodeId}`);
    this.name = 'MissingK2KeyError';
    this.nodeId = nodeId;
  }
}

/**
 * Decrypt a settings snapshot using K2.
 *
 * The node encrypts: base64url(JSON) -> AES-256-GCM -> ciphertext + tag
 * AAD format: "{nodeId}:settings:snapshot"
 *
 * After GCM decrypt we get the base64url-encoded JSON,
 * which we decode then parse.
 */
export async function decryptSettingsSnapshot(
  nodeId: string,
  ciphertext: string,
  nonce: string,
  tag: string,
): Promise<SettingsSnapshot> {
  const k2 = await getK2(nodeId);
  if (!k2) {
    throw new MissingK2KeyError(nodeId);
  }

  const aad = `${nodeId}:settings:snapshot`;

  // aesGcmDecrypt returns base64url-encoded plaintext (native bridge encoding)
  const plaintextB64url = await aesGcmDecrypt(k2.k2, nonce, ciphertext, tag, aad);

  // Decode base64url to get raw JSON string
  const jsonStr = base64UrlDecode(plaintextB64url);

  return JSON.parse(jsonStr);
}
