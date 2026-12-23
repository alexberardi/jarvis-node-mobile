import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, ActivityIndicator, Button, Checkbox, Divider, Icon, Modal, Portal, SegmentedButtons, Snackbar, Surface, Switch, Text, TouchableRipple, useTheme } from 'react-native-paper';
import Menu from '../../components/Menu';
import Markdown from 'react-native-markdown-display';

import { K2BackupCard } from '../../components/K2QRCode';
import { HelpIcon, InfoHelperText } from '../../components/HelpIcon';
import { helpCopy } from '../../copy/help';
import { getK2 } from '../../services/k2Service';
import type { K2KeyPair } from '../../services/k2Service';

import { useAuth } from '../../auth/AuthContext';
import { NodeKindIcon } from '../../components/NodeKindIcon';
import { useNodeKinds } from '../../hooks/useNodeKinds';
import { isDesktopAgent, nodeDisplayName } from '../../utils/nodeKind';
import { storedDataErrorMessage } from '../../utils/storedDataError';
import { buildSyncPushes } from '../../services/syncPushes';
import { NodeSettingsTab, NodesStackParamList, RootStackParamList } from '../../navigation/types';
import {
  requestSettingsSnapshot,
  pollSettingsResult,
} from '../../api/nodeSettingsApi';
import {
  decryptSettingsSnapshot,
  CommandSettingsEntry,
  CommandSecretEntry,
  DeviceFamilyEntry,
  AgentEntry,
  FastPathEntry,
} from '../../services/settingsDecryptService';
import { listNodes, NodeInfo, nodeNeedsK2 } from '../../api/nodeApi';
import { HouseholdMember, listHouseholdMembers } from '../../api/householdApi';
import {
  CommandSummary,
  listCommands as listCommandDataCommands,
} from '../../api/commandDataApi';
import { hasK2, generateK2, storeK2 } from '../../services/k2Service';
import { provisionK2ToNode } from '../../api/nodeSettingsApi';
import SecretEditDialog from '../../components/SecretEditDialog';
import { encryptAndPushConfig } from '../../services/configPushService';
import type { AuthenticationConfig } from '../../types/SmartHome';
import { requestUninstall, pollUninstallStatus } from '../../api/packageInstallApi';
import { configErrorBadge, needsSetupLabel } from '../../utils/packageStatus';
import { userSecretDisplayValue } from '../../utils/userSecret';
import { isShown } from '../../utils/credentials';
import KeyboardSafeView from '../../components/KeyboardSafeView';

type ScreenRoute = RouteProp<NodesStackParamList, 'NodeSettings'>;

type LoadState = 'loading' | 'loaded' | 'error' | 'timeout' | 'needs_k2';
type Tab = NodeSettingsTab;
const TAB_TITLES: Record<Tab, string> = {
  commands: 'Packages',
  agents: 'Background tasks',
  integrations: 'Credentials',
  stored_data: 'Stored data',
};

function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  if (seconds < 3600) {
    const m = Math.round(seconds / 60);
    return m === 1 ? '1 minute' : `${m} minutes`;
  }
  if (seconds < 86400) {
    const h = Math.round(seconds / 3600);
    return h === 1 ? '1 hour' : `${h} hours`;
  }
  const d = Math.round(seconds / 86400);
  return d === 1 ? '1 day' : `${d} days`;
}

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 30000;

/** A group of deduplicated secrets + optional auth, keyed by service name. */
interface ServiceGroup {
  serviceName: string;
  secrets: CommandSecretEntry[];
  auth?: AuthenticationConfig;
  authUrlSecret?: CommandSecretEntry;
  setupGuide?: string;
  commands: string[];
  /** Maps command_name (raw) to enabled state */
  commandStates: Record<string, boolean>;
  /** Agents whose associated_service matches this group's serviceName. */
  agents: AgentEntry[];
  /** Per-command fast-path metadata for the "Inspect fast-paths" screen. */
  fastPathsByCommand: { command_name: string; fast_paths: FastPathEntry[] }[];
}

const NodeSettingsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<NodesStackParamList>>();
  // Separate handle for root-stack jumps (CommandData lives there).
  const rootNavigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<ScreenRoute>();
  const theme = useTheme();
  const { state: authState } = useAuth();
  // `tab` = opened from one of the node screen's cards: just that tab, no tab bar.
  const { nodeId, room, tab: onlyTab } = route.params;

  const [tab, setTab] = useState<Tab>(onlyTab ?? 'commands');
  const [loadState, setLoadState] = useState<LoadState>('loading');
  // After the first load, reloads (a saved secret, Apply Defaults, coming back from
  // sign-in) keep the page and its scroll position: they run in the background and a
  // failure shows as a note instead of replacing the page.
  const loadedRef = useRef(false);
  const [bgRefreshing, setBgRefreshing] = useState(false);
  const [bgNote, setBgNote] = useState<string | null>(null);
  const [commands, setCommands] = useState<CommandSettingsEntry[]>([]);
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [deviceFamilies, setDeviceFamilies] = useState<DeviceFamilyEntry[]>([]);
  // Values for show_when: the controlling field can belong to another package on this node.
  const secretValues = useMemo(() => {
    const values: Record<string, string> = {};
    for (const s of [...commands, ...agents, ...deviceFamilies].flatMap((x) => x.secrets ?? [])) {
      if (s.value != null && !(s.key in values)) values[s.key] = s.value;
    }
    return values;
  }, [commands, agents, deviceFamilies]);
  // Hidden fields keep their values; they just aren't listed.
  const shownSecrets = (secrets: CommandSecretEntry[]) => secrets.filter((s) => isShown(s, (k) => secretValues[k]));
  const [error, setError] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Secret edit dialog state
  const [editingSecret, setEditingSecret] = useState<{
    key: string;
    description: string;
    valueType: string;
    scope: string;
    isSet: boolean;
    currentValue?: string;
    enumValues?: string[];
    presets?: Record<string, Record<string, string>>;
  } | null>(null);

  // Track enabled/disabled state per command (keyed by raw command_name)
  const [commandStates, setCommandStates] = useState<Record<string, boolean>>({});
  const [contextSharing, setContextSharing] = useState<Record<string, boolean>>({});

  // Track enabled/disabled state per agent (keyed by raw agent_name)
  const [agentStates, setAgentStates] = useState<Record<string, boolean>>({});

  // Personal scope info tooltip
  const [showPersonalInfo, setShowPersonalInfo] = useState(false);

  // Setup guide modal
  const [guideContent, setGuideContent] = useState<{ title: string; markdown: string } | null>(null);

  // Ellipsis menu state (which group's menu is open)
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  // Uninstall state
  const [uninstallingCommand, setUninstallingCommand] = useState<string | null>(null);

  // Export K2 flow
  const [exportKeyPair, setExportKeyPair] = useState<K2KeyPair | null>(null);

  // This node's kind (desktop agent or Pi) — for the Stored Data error wording.
  const thisNodeKinds = useNodeKinds(authState.activeHouseholdId, [nodeId]);
  const isDesktopRef = useRef(false);
  isDesktopRef.current = isDesktopAgent(thisNodeKinds[nodeId]);

  // Stored Data tab state
  const [storedDataCommands, setStoredDataCommands] = useState<CommandSummary[] | null>(null);
  const [storedDataLoading, setStoredDataLoading] = useState(false);
  const [storedDataError, setStoredDataError] = useState<string | null>(null);

  // Household members — fetched lazily when the snapshot contains a
  // "user"-type secret. null means not loaded (or the fetch failed), in
  // which case user-type secrets degrade to a plain id input.
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[] | null>(null);

  // Sync flow state
  const [householdNodes, setHouseholdNodes] = useState<(NodeInfo & { hasK2: boolean })[]>([]);
  const [syncGroup, setSyncGroup] = useState<ServiceGroup | null>(null);
  const [syncStep, setSyncStep] = useState<'nodes' | 'secrets' | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [selectedSecretKeys, setSelectedSecretKeys] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);

  // Group commands by associated_service, dedup secrets within each group
  const serviceGroups = useMemo(() => {
    const groupMap = new Map<string, ServiceGroup>();

    for (const cmd of commands) {
      const serviceName =
        cmd.associated_service ??
        cmd.command_name.replace(/_/g, ' ');

      let group = groupMap.get(serviceName);
      if (!group) {
        group = { serviceName, secrets: [], commands: [], commandStates: {}, agents: [], auth: undefined, setupGuide: undefined, fastPathsByCommand: [] };
        groupMap.set(serviceName, group);
      }

      // Collect fast-path metadata for the "Inspect fast-paths" screen.
      // Only include commands that actually declare patterns.
      if (cmd.fast_paths && cmd.fast_paths.length > 0) {
        group.fastPathsByCommand.push({
          command_name: cmd.command_name,
          fast_paths: cmd.fast_paths,
        });
      }

      // Take first setup guide for the group
      if (cmd.setup_guide && !group.setupGuide) {
        group.setupGuide = cmd.setup_guide;
      }

      // Dedup secrets by key within the group
      const existingKeys = new Set(group.secrets.map((s) => s.key));
      for (const secret of cmd.secrets) {
        if (!existingKeys.has(secret.key)) {
          group.secrets.push(secret);
          existingKeys.add(secret.key);
        }
      }

      // Take first auth config for the group
      if (cmd.authentication && !group.auth) {
        group.auth = cmd.authentication;
        group.authUrlSecret = cmd.secrets.find(
          (s) => (s.key.endsWith('_REST_URL') || s.key.endsWith('_URL')) && s.is_set && s.value,
        );
      }

      const displayName = cmd.command_name.replace(/_/g, ' ');
      if (!group.commands.includes(displayName)) {
        group.commands.push(displayName);
      }

      // Track enabled state per raw command_name
      group.commandStates[cmd.command_name] = commandStates[cmd.command_name] !== false;
    }

    // Attach agents to their parent group when associated_service matches.
    // Agents without an associated_service stay out of any group (they show
    // up in the Agents tab only).
    for (const agent of agents) {
      if (!agent.associated_service) continue;
      const group = groupMap.get(agent.associated_service);
      if (!group) continue;
      group.agents.push(agent);
      // Agent secrets (e.g. NOTIFICATION_FILTER) flow into the group's
      // shared secret list with the same dedup-by-key rule used for commands.
      const existingKeys = new Set(group.secrets.map((s) => s.key));
      for (const secret of agent.secrets ?? []) {
        if (!existingKeys.has(secret.key)) {
          group.secrets.push(secret);
          existingKeys.add(secret.key);
        }
      }
    }

    // Sort: integrations with secrets on top, then integrations without secrets,
    // then standalone commands without secrets at the bottom
    const groups = Array.from(groupMap.values());
    groups.sort((a, b) => {
      const aHasSecrets = a.secrets.length > 0;
      const bHasSecrets = b.secrets.length > 0;
      const aIsGroup = Object.keys(a.commandStates).length > 1;
      const bIsGroup = Object.keys(b.commandStates).length > 1;

      // Tier: 0 = has secrets (complex), 1 = multi-command group (integration),
      //        2 = standalone (simple)
      const tierA = aHasSecrets ? 0 : aIsGroup ? 1 : 2;
      const tierB = bHasSecrets ? 0 : bIsGroup ? 1 : 2;

      if (tierA !== tierB) return tierA - tierB;
      return a.serviceName.localeCompare(b.serviceName);
    });

    return groups;
  }, [commands, commandStates, agents]);

  // Integrations tab shows groups with shared connection state — anything
  // that bundles multiple components (commands+agents) or has secrets.
  // A single-command package with no secrets and no agents is tier 2
  // standalone and shows up only in the Commands tab.
  const integrationServiceGroups = useMemo(
    () => serviceGroups.filter(
      (g) =>
        g.secrets.length > 0 ||
        Object.keys(g.commandStates).length + g.agents.length > 1,
    ),
    [serviceGroups],
  );

  // Flat sorted list for the Commands tab — every command, regardless of
  // whether it belongs to an integration. Sort by display name so user can
  // find things alphabetically.
  const flatCommands = useMemo(
    () => [...commands].sort((a, b) =>
      a.command_name.localeCompare(b.command_name),
    ),
    [commands],
  );

  // Flat sorted list for the Agents tab.
  const flatAgents = useMemo(
    () => [...agents].sort((a, b) =>
      a.agent_name.localeCompare(b.agent_name),
    ),
    [agents],
  );

  const cleanup = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const [provisioningK2, setProvisioningK2] = useState(false);
  // Set once this screen makes a key: the node's heartbeat clears needs_k2 a few seconds later.
  const provisionedRef = useRef(false);

  const provisionAndLoad = useCallback(async () => {
    setProvisioningK2(true);
    try {
      const keyPair = await generateK2(nodeId);
      await provisionK2ToNode(nodeId, keyPair.k2, keyPair.kid, keyPair.createdAt);
      await storeK2(keyPair);
      provisionedRef.current = true;
      // Small delay for node to process K2
      await new Promise((r) => setTimeout(r, 1000));
      setLoadState('loading');
      loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to provision encryption key');
      setLoadState('error');
    } finally {
      setProvisioningK2(false);
    }
  }, [nodeId]);

  const loadSettings = useCallback(async () => {
    const token = authState.accessToken;
    if (!token) {
      setError('Not authenticated');
      setLoadState('error');
      return;
    }

    // A key on this phone is no use if the node has none (its key was reset): make a new one.
    const k2Exists = await hasK2(nodeId);
    if (!k2Exists || (!provisionedRef.current && (await nodeNeedsK2(nodeId)))) {
      setLoadState('needs_k2');
      return;
    }

    const background = loadedRef.current;
    // A failure: a note above the kept page in the background, else the error screen.
    const fail = (state: 'error' | 'timeout', message: string) => {
      if (background) {
        setBgRefreshing(false);
        setBgNote(message);
      } else {
        setError(message);
        setLoadState(state);
      }
    };
    setError(null);
    setBgNote(null);
    if (background) setBgRefreshing(true);
    else setLoadState('loading');

    try {
      const { request_id } = await requestSettingsSnapshot(nodeId);
      const startTime = Date.now();

      const poll = async () => {
        if (Date.now() - startTime > POLL_TIMEOUT_MS) {
          fail('timeout', 'Node did not respond in time. Is it online?');
          return;
        }

        try {
          const result = await pollSettingsResult(nodeId, request_id);

          if (result.status === 'fulfilled' && result.snapshot) {
            try {
              const snapshot = await decryptSettingsSnapshot(
                nodeId,
                result.snapshot.ciphertext,
                result.snapshot.nonce,
                result.snapshot.tag,
              );
              setCommands(snapshot.commands);
              setAgents(snapshot.agents ?? []);
              console.log('[DEBUG] device_families from snapshot:', JSON.stringify((snapshot.device_families ?? []).map((f: any) => f.family_name)));
              setDeviceFamilies(snapshot.device_families ?? []);
              const states: Record<string, boolean> = {};
              for (const cmd of snapshot.commands) {
                states[cmd.command_name] = cmd.enabled !== false;
              }
              setCommandStates(states);
              const sharing: Record<string, boolean> = {};
              for (const cmd of snapshot.commands) {
                if (cmd.call_context) sharing[cmd.command_name] = cmd.call_context.enabled !== false;
              }
              setContextSharing(sharing);
              const aStates: Record<string, boolean> = {};
              for (const a of snapshot.agents ?? []) {
                aStates[a.agent_name] = a.enabled !== false;
              }
              setAgentStates(aStates);
              setLoadState('loaded');
              loadedRef.current = true;
              setBgRefreshing(false);
            } catch (decryptErr) {
              console.error('Settings decryption failed:', decryptErr);
              fail(
                'error',
                'Failed to decrypt settings: ' +
                  (decryptErr instanceof Error ? decryptErr.message : String(decryptErr)),
              );
            }
            return;
          }

          // Still pending — poll again
          pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        } catch {
          // 202 responses may throw in some axios configs — treat as pending
          pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        }
      };

      await poll();
    } catch (err) {
      fail('error', err instanceof Error ? err.message : 'Failed to request settings');
    }
  }, [nodeId, authState.accessToken]);

  useEffect(() => {
    loadSettings();
    return cleanup;
  }, [loadSettings, cleanup]);

  // Refresh settings when returning from auth screen
  const hasNavigatedAwayRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (hasNavigatedAwayRef.current) {
        cleanup();
        loadSettings();
      }
      return () => {
        hasNavigatedAwayRef.current = true;
      };
    }, [loadSettings, cleanup]),
  );

  const handleRefresh = useCallback(async () => {
    cleanup();
    await loadSettings();
  }, [loadSettings, cleanup]);

  // Fetch the Stored Data command list lazily — only when the tab is first
  // opened. Re-fetched on a manual pull-to-refresh from the same tab.
  const loadStoredDataCommands = useCallback(async () => {
    setStoredDataLoading(true);
    setStoredDataError(null);
    try {
      const commands = await listCommandDataCommands(nodeId);
      setStoredDataCommands(commands);
    } catch (err) {
      console.error('[NodeSettings] listCommandDataCommands failed', err);
      setStoredDataError(
        storedDataErrorMessage(err, isDesktopRef.current, 'Could not load stored data.'),
      );
    } finally {
      setStoredDataLoading(false);
    }
  }, [nodeId]);

  // Only the first open loads on its own. After a failure it waits for Retry:
  // re-firing here would re-ask a node that isn't answering every 10 s, forever.
  useEffect(() => {
    if (
      tab === 'stored_data' &&
      storedDataCommands === null &&
      !storedDataLoading &&
      storedDataError === null
    ) {
      loadStoredDataCommands();
    }
  }, [tab, storedDataCommands, storedDataLoading, storedDataError, loadStoredDataCommands]);

  // Any "user"-type secret in the snapshot needs the household members list
  // (picker options + id → name previews).
  const hasUserTypeSecrets = useMemo(() => {
    const allSecrets = [
      ...commands.flatMap((c) => c.secrets),
      ...agents.flatMap((a) => a.secrets ?? []),
      ...deviceFamilies.flatMap((f) => f.secrets),
    ];
    return allSecrets.some((s) => s.value_type === 'user');
  }, [commands, agents, deviceFamilies]);

  // A user-scoped key declared by BOTH a command and an agent resolves to one
  // storage slot on the node, so an agent that re-declares CALENDAR_USERNAME is
  // already reusing the command's credential — there is nothing separate to
  // enter. Map key → the command entry that owns it, so the agent's copy can
  // render as inherited instead of as a blank field the user re-types.
  //
  // The command entry is also the trustworthy one: the node resolves agent
  // secrets with no user context, so an agent's `is_set`/`value` for a
  // user-scoped key always reads as unset regardless of what's stored.
  const inheritedUserSecrets = useMemo(() => {
    const map = new Map<string, { serviceName: string; secret: CommandSecretEntry }>();
    for (const cmd of commands) {
      if (!cmd.associated_service) continue;
      for (const secret of cmd.secrets) {
        if (secret.scope !== 'user') continue;
        const existing = map.get(secret.key);
        // If several commands declare the key, prefer a configured one.
        if (!existing || (!existing.secret.is_set && secret.is_set)) {
          map.set(secret.key, { serviceName: cmd.associated_service, secret });
        }
      }
    }
    return map;
  }, [commands]);

  useEffect(() => {
    const hId = authState.activeHouseholdId;
    const token = authState.accessToken;
    if (!hasUserTypeSecrets || householdMembers !== null || !hId || !token) return;

    let cancelled = false;
    listHouseholdMembers(hId, token)
      .then((members) => {
        if (!cancelled) setHouseholdMembers(members);
      })
      .catch((err) => {
        // Leave null — user-type secrets fall back to a plain id input.
        console.error('[NodeSettings] listHouseholdMembers failed', err);
      });
    return () => {
      cancelled = true;
    };
  }, [hasUserTypeSecrets, householdMembers, authState.activeHouseholdId, authState.accessToken]);

  const handleSecretPress = (secret: CommandSecretEntry) => {
    setEditingSecret({
      key: secret.key,
      description: secret.description,
      valueType: secret.value_type,
      scope: secret.scope,
      isSet: secret.is_set,
      currentValue: !secret.is_sensitive ? secret.value : undefined,
      enumValues: secret.enum_values,
      presets: secret.presets,
    });
  };

  const handleSecretSaved = () => {
    setEditingSecret(null);
    cleanup();
    loadSettings();
  };

  const handlePresetsAvailable = useCallback(
    (presetValues: Record<string, string>) => {
      const entries = Object.entries(presetValues);
      // Find friendly names from all known secrets
      const allSecrets = commands.flatMap((c) => c.secrets);
      const lines = entries.map(([key, val]) => {
        const secret = allSecrets.find((s) => s.key === key);
        return `${secret?.friendly_name ?? key}: ${val}`;
      });

      Alert.alert(
        'Apply Defaults?',
        `This will set:\n\n${lines.join('\n')}\n\nYou can override individual values afterward.`,
        [
          { text: 'Skip', style: 'cancel' },
          {
            text: 'Apply',
            onPress: async () => {
              try {
                // Shared and personal keys go out separately (syncPushes.ts):
                // a user-tagged push would file shared keys as this user's.
                const pushes = buildSyncPushes(
                  entries.map(([key]) => ({
                    key,
                    scope: allSecrets.find((s) => s.key === key)?.scope,
                  })),
                  presetValues,
                  authState.user?.id,
                );
                for (const push of pushes) {
                  await encryptAndPushConfig(nodeId, 'settings:secrets', push);
                }
                cleanup();
                loadSettings();
              } catch {
                Alert.alert('Error', 'Failed to apply defaults');
              }
            },
          },
        ],
      );
    },
    [commands, nodeId, cleanup, loadSettings],
  );

  const handleUninstall = useCallback(
    (group: ServiceGroup) => {
      setOpenMenu(null);
      const rawNames = Object.keys(group.commandStates);
      const commandName = rawNames[0] ?? group.serviceName;
      const displayName = group.serviceName;
      Alert.alert(
        'Uninstall Package',
        `Remove "${displayName}" from this node?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Uninstall',
            style: 'destructive',
            onPress: async () => {
              setUninstallingCommand(commandName);
              try {
                const { id } = await requestUninstall(nodeId, commandName, 'command');
                // 60 × 2s = 120s — uninstall now restarts the node
                // (resilient installs); the result posts only after the
                // node boots back up and discovery re-initializes. The
                // poll returns 'restarting' (non-terminal) in between.
                let attempts = 0;
                while (attempts < 60) {
                  await new Promise((r) => setTimeout(r, 2000));
                  const result = await pollUninstallStatus(nodeId, id);
                  if (result.status === 'completed') {
                    setUninstallingCommand(null);
                    cleanup();
                    loadSettings();
                    return;
                  }
                  if (result.status === 'failed') {
                    setUninstallingCommand(null);
                    Alert.alert('Failed', result.error_message ?? 'Uninstall failed');
                    return;
                  }
                  attempts++;
                }
                setUninstallingCommand(null);
                Alert.alert('Timeout', 'Node did not respond in time.');
              } catch (err) {
                setUninstallingCommand(null);
                Alert.alert('Error', 'Failed to request uninstall');
              }
            },
          },
        ],
      );
    },
    [nodeId, cleanup, loadSettings],
  );

  const handleUninstallCommand = useCallback(
    (cmd: CommandSettingsEntry) => {
      setOpenMenu(null);
      const commandName = cmd.command_name;
      const displayName = commandName.replace(/_/g, ' ');
      Alert.alert(
        'Uninstall Package',
        `Remove "${displayName}" from this node?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Uninstall',
            style: 'destructive',
            onPress: async () => {
              setUninstallingCommand(commandName);
              try {
                const { id } = await requestUninstall(nodeId, commandName, 'command');
                // 60 × 2s = 120s — uninstall now restarts the node
                // (resilient installs); the result posts only after the
                // node boots back up and discovery re-initializes. The
                // poll returns 'restarting' (non-terminal) in between.
                let attempts = 0;
                while (attempts < 60) {
                  await new Promise((r) => setTimeout(r, 2000));
                  const result = await pollUninstallStatus(nodeId, id);
                  if (result.status === 'completed') {
                    setUninstallingCommand(null);
                    cleanup();
                    loadSettings();
                    return;
                  }
                  if (result.status === 'failed') {
                    setUninstallingCommand(null);
                    Alert.alert('Failed', result.error_message ?? 'Uninstall failed');
                    return;
                  }
                  attempts++;
                }
                setUninstallingCommand(null);
                Alert.alert('Timeout', 'Node did not respond in time.');
              } catch (err) {
                setUninstallingCommand(null);
                Alert.alert('Error', 'Failed to request uninstall');
              }
            },
          },
        ],
      );
    },
    [nodeId, cleanup, loadSettings],
  );

  const handleUninstallFamily = useCallback(
    (family: DeviceFamilyEntry) => {
      setOpenMenu(null);
      Alert.alert(
        'Uninstall Package',
        `Remove "${family.friendly_name}" from this node? All configured secrets will be removed.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Uninstall',
            style: 'destructive',
            onPress: async () => {
              setUninstallingCommand(family.family_name);
              try {
                const { id } = await requestUninstall(nodeId, family.family_name, 'device_protocol');
                // 60 × 2s = 120s — uninstall now restarts the node
                // (resilient installs); the result posts only after the
                // node boots back up and discovery re-initializes. The
                // poll returns 'restarting' (non-terminal) in between.
                let attempts = 0;
                while (attempts < 60) {
                  await new Promise((r) => setTimeout(r, 2000));
                  const result = await pollUninstallStatus(nodeId, id);
                  if (result.status === 'completed') {
                    setUninstallingCommand(null);
                    cleanup();
                    loadSettings();
                    return;
                  }
                  if (result.status === 'failed') {
                    setUninstallingCommand(null);
                    Alert.alert('Failed', result.error_message ?? 'Uninstall failed');
                    return;
                  }
                  attempts++;
                }
                setUninstallingCommand(null);
                Alert.alert('Timeout', 'Node did not respond in time.');
              } catch (err) {
                setUninstallingCommand(null);
                Alert.alert('Error', 'Failed to request uninstall');
              }
            },
          },
        ],
      );
    },
    [nodeId, cleanup, loadSettings],
  );

  const handleAuthenticate = (group: ServiceGroup) => {
    if (!group.auth || !authState.accessToken) return;

    navigation.navigate('IntegrationAuth', {
      authConfig: JSON.stringify(group.auth),
      nodeId,
      accessToken: authState.accessToken,
      providerBaseUrl: group.authUrlSecret?.value,
    });
  };

  const handleScanForDevices = () => {
    // Navigate to SmartHomeSetup navigator > DeviceDiscovery screen
    (navigation as any).navigate('SmartHomeSetup', {
      screen: 'DeviceDiscovery',
      params: { nodeId },
    });
  };

  const handleAuthenticateFamily = (family: DeviceFamilyEntry) => {
    if (!family.authentication || !authState.accessToken) return;

    // Interpolate secret values into the auth config URLs.
    // e.g. Nest's authorize_url contains {project_id} which must be
    // replaced with the actual NEST_PROJECT_ID before opening the browser.
    const authConfig = { ...family.authentication };
    if (authConfig.authorize_url && family.secrets) {
      for (const secret of family.secrets) {
        if (secret.value) {
          // Replace {KEY_NAME} patterns — strip the provider prefix and
          // try both the raw key and a lowercase short form.
          const placeholder = `{${secret.key.toLowerCase()}}`;
          const shortKey = secret.key.replace(/^[A-Z]+_/, '').toLowerCase();
          const shortPlaceholder = `{${shortKey}}`;
          authConfig.authorize_url = authConfig.authorize_url
            .replace(placeholder, secret.value)
            .replace(shortPlaceholder, secret.value);
        }
      }
    }

    navigation.navigate('IntegrationAuth', {
      authConfig: JSON.stringify(authConfig),
      nodeId,
      accessToken: authState.accessToken,
    });
  };

  const handleToggleCommand = useCallback(
    async (commandName: string, enabled: boolean) => {
      const token = authState.accessToken;
      if (!token) return;

      // Optimistic update
      setCommandStates((prev) => ({ ...prev, [commandName]: enabled }));

      try {
        await encryptAndPushConfig(nodeId, 'command_registry', {
          command_name: commandName,
          enabled: enabled ? 'true' : 'false',
        });
      } catch (err) {
        console.error('Failed to toggle command:', err);
        // Revert on error
        setCommandStates((prev) => ({ ...prev, [commandName]: !enabled }));
      }
    },
    [nodeId, authState.accessToken],
  );

  // "Share with phone calls": whether the command answers call plans' context queries; the
  // node enforces it (context_sharing push, jarvis-server#573).
  const handleToggleContextSharing = useCallback(
    async (commandName: string, enabled: boolean) => {
      if (!authState.accessToken) return;
      setContextSharing((prev) => ({ ...prev, [commandName]: enabled }));
      try {
        await encryptAndPushConfig(nodeId, 'context_sharing', {
          command_name: commandName,
          enabled: enabled ? 'true' : 'false',
        });
      } catch (err) {
        console.error('Failed to switch context sharing:', err);
        setContextSharing((prev) => ({ ...prev, [commandName]: !enabled }));
      }
    },
    [nodeId, authState.accessToken],
  );

  const handleToggleAgent = useCallback(
    async (agentName: string, enabled: boolean) => {
      const token = authState.accessToken;
      if (!token) return;

      setAgentStates((prev) => ({ ...prev, [agentName]: enabled }));

      try {
        await encryptAndPushConfig(nodeId, 'agent_registry', {
          agent_name: agentName,
          enabled: enabled ? 'true' : 'false',
        });
      } catch (err) {
        console.error('Failed to toggle agent:', err);
        setAgentStates((prev) => ({ ...prev, [agentName]: !enabled }));
      }
    },
    [nodeId, authState.accessToken],
  );

  // ── Sync flow handlers ──────────────────────────────────────────────

  const startSyncFlow = useCallback(async (group: ServiceGroup) => {
    setOpenMenu(null);
    setSyncGroup(group);

    // Fetch sibling nodes in the household
    try {
      const hId = authState.activeHouseholdId;
      const allNodes = await listNodes(hId ?? undefined);
      const siblings = allNodes.filter((n) => n.node_id !== nodeId);

      // Check which siblings have K2 on this device
      const withK2 = await Promise.all(
        siblings.map(async (n) => ({
          ...n,
          hasK2: await hasK2(n.node_id),
        })),
      );
      setHouseholdNodes(withK2);

      // Pre-select all nodes that have K2
      setSelectedNodeIds(new Set(withK2.filter((n) => n.hasK2).map((n) => n.node_id)));
      setSyncStep('nodes');
    } catch {
      Alert.alert('Error', 'Could not load household nodes');
    }
  }, [authState.activeHouseholdId, nodeId]);

  const handleNodeSelectionDone = useCallback(() => {
    if (selectedNodeIds.size === 0) {
      Alert.alert('No Nodes Selected', 'Select at least one node to sync to.');
      return;
    }
    if (!syncGroup) return;

    // Pre-select all secrets that have values
    const setSecrets = syncGroup.secrets.filter((s) => s.is_set).map((s) => s.key);
    setSelectedSecretKeys(new Set(setSecrets));
    setSyncStep('secrets');
  }, [selectedNodeIds, syncGroup]);

  const handleSyncExecute = useCallback(async () => {
    if (!syncGroup || selectedNodeIds.size === 0 || selectedSecretKeys.size === 0) return;

    setSyncing(true);

    // Build the secrets map from the current snapshot
    const secretsMap: Record<string, string> = {};
    for (const secret of syncGroup.secrets) {
      if (selectedSecretKeys.has(secret.key) && secret.value) {
        secretsMap[secret.key] = secret.value;
      }
    }

    // Check if we have sensitive secrets that need include_values
    const hasMissingSensitiveValues = syncGroup.secrets.some(
      (s) => selectedSecretKeys.has(s.key) && s.is_set && !s.value && s.is_sensitive,
    );

    if (hasMissingSensitiveValues) {
      // Re-request snapshot with include_values to get sensitive values
      try {
        const { request_id } = await requestSettingsSnapshot(nodeId, true);
        // Poll for result
        let attempts = 0;
        while (attempts < 15) {
          await new Promise((r) => setTimeout(r, 2000));
          const result = await pollSettingsResult(nodeId, request_id);
          if (result.status === 'fulfilled' && result.snapshot) {
            const snapshot = await decryptSettingsSnapshot(
              nodeId,
              result.snapshot.ciphertext,
              result.snapshot.nonce,
              result.snapshot.tag,
            );
            // Extract values from the full snapshot (commands + device families)
            for (const cmd of snapshot.commands) {
              for (const secret of cmd.secrets) {
                if (selectedSecretKeys.has(secret.key) && secret.value) {
                  secretsMap[secret.key] = secret.value;
                }
              }
            }
            for (const family of snapshot.device_families ?? []) {
              for (const secret of family.secrets) {
                if (selectedSecretKeys.has(secret.key) && secret.value) {
                  secretsMap[secret.key] = secret.value;
                }
              }
            }
            break;
          }
          attempts++;
        }
      } catch (err) {
        console.error('Failed to fetch full snapshot for sync:', err);
      }
    }

    // Shared and personal secrets go out as separate pushes: a push tagged
    // with __user_id__ is filed entirely as that user's (see syncPushes.ts).
    const pushes = buildSyncPushes(
      syncGroup.secrets.filter((s) => selectedSecretKeys.has(s.key)),
      secretsMap,
      authState.user?.id,
    );
    if (pushes.length === 0) {
      Alert.alert('Nothing to Sync', 'No secret values available to sync.');
      setSyncing(false);
      return;
    }

    // Push to each selected node; a node counts once all its pushes landed.
    let successCount = 0;
    let failCount = 0;
    for (const targetNodeId of selectedNodeIds) {
      try {
        for (const push of pushes) {
          await encryptAndPushConfig(targetNodeId, 'settings:secrets', push);
        }
        successCount++;
      } catch (err) {
        console.error(`Sync to ${targetNodeId} failed:`, err);
        failCount++;
      }
    }

    setSyncing(false);
    setSyncStep(null);
    setSyncGroup(null);

    if (failCount === 0) {
      Alert.alert('Sync Complete', `Settings synced to ${successCount} node${successCount > 1 ? 's' : ''}.`);
    } else {
      Alert.alert('Sync Partial', `${successCount} succeeded, ${failCount} failed. Nodes without imported K2 keys cannot receive synced settings.`);
    }
  }, [syncGroup, selectedNodeIds, selectedSecretKeys, nodeId, authState.user?.id]);

  const toggleNodeSelection = (nid: string) => {
    setSelectedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(nid)) next.delete(nid);
      else next.add(nid);
      return next;
    });
  };

  const toggleSecretSelection = (key: string) => {
    setSelectedSecretKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // ── Render helpers ─────────────────────────────────────────────────

  /** A secret satisfied by another component's shared user-scoped slot. Shown
   * read-only — editing it here would just re-enter the same credential. */
  const renderInheritedSecretRow = (
    secret: CommandSecretEntry,
    owner: { serviceName: string; secret: CommandSecretEntry },
    isLast: boolean,
    disabled: boolean,
  ) => {
    const isSet = owner.secret.is_set;
    const label = owner.secret.friendly_name ?? secret.friendly_name ?? secret.key;

    return (
      <View key={secret.key} style={disabled ? { opacity: 0.4 } : undefined}>
        <View style={styles.secretRow}>
          <Icon
            source={isSet ? 'check-circle' : 'circle-outline'}
            size={20}
            color={isSet ? theme.colors.primary : theme.colors.outlineVariant}
          />
          <View style={styles.secretInfo}>
            <Text variant="bodyMedium" style={{ fontWeight: '500' }}>
              {label}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {isSet
                ? `Configured in ${owner.serviceName}`
                : `Set this up in ${owner.serviceName}`}
            </Text>
          </View>
          <Icon source="link-variant" size={18} color={theme.colors.outlineVariant} />
        </View>
        {!isLast && <Divider />}
      </View>
    );
  };

  const renderSecretRow = (secret: CommandSecretEntry, isLast: boolean, disabled: boolean = false) => {
    const isSet = secret.is_set;
    const iconName = isSet ? 'check-circle' : secret.required ? 'alert-circle' : 'circle-outline';
    const iconColor = isSet
      ? theme.colors.primary
      : secret.required
        ? theme.colors.error
        : theme.colors.outlineVariant;

    // "user"-type secrets store a user id — preview the member's name instead.
    const valuePreview = !secret.is_sensitive && secret.value
      ? secret.value_type === 'user'
        ? userSecretDisplayValue(secret.value, householdMembers)
        : secret.value
      : undefined;

    return (
      <View key={secret.key} style={disabled ? { opacity: 0.4 } : undefined}>
        <TouchableRipple onPress={() => handleSecretPress(secret)} disabled={disabled}>
          <View style={styles.secretRow}>
            <Icon source={iconName} size={20} color={iconColor} />
            <View style={styles.secretInfo}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text variant="bodyMedium" style={{ fontWeight: '500' }}>
                  {secret.friendly_name ?? secret.key}
                </Text>
                {secret.scope === 'user' && (
                  <Pressable onPress={() => setShowPersonalInfo(true)} hitSlop={8}>
                    <Icon
                      source="account"
                      size={14}
                      color={theme.colors.primary}
                    />
                  </Pressable>
                )}
              </View>
              {valuePreview ? (
                <Text
                  variant="bodySmall"
                  numberOfLines={1}
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  {valuePreview}
                </Text>
              ) : (
                <Text
                  variant="bodySmall"
                  style={{ color: isSet ? theme.colors.onSurfaceVariant : iconColor }}
                >
                  {isSet ? 'Configured' : secret.required ? 'Required' : 'Optional'}
                </Text>
              )}
            </View>
            <Icon source="chevron-right" size={20} color={theme.colors.outlineVariant} />
          </View>
        </TouchableRipple>
        {!isLast && <Divider />}
      </View>
    );
  };

  const renderServiceGroup = (group: ServiceGroup) => {
    const rawNames = Object.keys(group.commandStates);
    const menuKey = group.serviceName;
    const hasConfiguredSecrets = group.secrets.some((s) => s.is_set);
    const isUninstalling = rawNames.some((n) => uninstallingCommand === n);
    const componentCount = rawNames.length + group.agents.length;

    if (isUninstalling) {
      return (
        <View key={group.serviceName} style={styles.groupContainer}>
          <Surface style={{ backgroundColor: theme.colors.surface, alignItems: 'center', paddingVertical: 20, borderRadius: 12, padding: 16 }} elevation={1}>
            <ActivityIndicator size="small" style={{ marginBottom: 8 }} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Uninstalling {group.serviceName}...
            </Text>
          </Surface>
        </View>
      );
    }

    return (
      <View key={group.serviceName} style={styles.groupContainer}>
        <View style={styles.groupHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <Text variant="titleMedium" style={{ fontWeight: '600' }}>
              {group.serviceName}
            </Text>
          </View>
          <Menu
            visible={openMenu === menuKey}
            onDismiss={() => setOpenMenu(null)}
            anchor={
              <TouchableRipple onPress={() => setOpenMenu(menuKey)} style={styles.menuAnchor}>
                <Icon source="dots-vertical" size={22} color={theme.colors.onSurfaceVariant} />
              </TouchableRipple>
            }
          >
            {hasConfiguredSecrets && householdNodes.length > 0 ? (
              <Menu.Item
                leadingIcon="sync"
                title="Sync to other nodes"
                onPress={() => startSyncFlow(group)}
              />
            ) : hasConfiguredSecrets ? (
              <Menu.Item
                leadingIcon="sync"
                title="Sync to other nodes"
                onPress={async () => {
                  setOpenMenu(null);
                  // Lazy-load household nodes to check if there are any
                  const hId = authState.activeHouseholdId;
                  const allNodes = await listNodes(hId ?? undefined);
                  const siblings = allNodes.filter((n) => n.node_id !== nodeId);
                  if (siblings.length === 0) {
                    Alert.alert('No Other Nodes', 'This is the only node in the household.');
                  } else {
                    // Store and start flow
                    const withK2 = await Promise.all(
                      siblings.map(async (n) => ({
                        ...n,
                        hasK2: await hasK2(n.node_id),
                      })),
                    );
                    setHouseholdNodes(withK2);
                    setSelectedNodeIds(new Set(withK2.filter((n) => n.hasK2).map((n) => n.node_id)));
                    setSyncGroup(group);
                    setSyncStep('nodes');
                  }
                }}
              />
            ) : null}
            {group.fastPathsByCommand.length > 0 ? (
              <Menu.Item
                leadingIcon="lightning-bolt-outline"
                title="Inspect fast-paths"
                onPress={() => {
                  setOpenMenu(null);
                  navigation.navigate('FastPathInspect', {
                    nodeId,
                    groupName: group.serviceName,
                    commandsJson: JSON.stringify(group.fastPathsByCommand),
                  });
                }}
              />
            ) : null}
            <Menu.Item
              leadingIcon="delete-outline"
              title="Uninstall"
              onPress={() => handleUninstall(group)}
            />
          </Menu>
        </View>

        {componentCount > 0 && (
          <Surface
            style={[
              styles.commandToggleCard,
              { backgroundColor: theme.colors.surface },
            ]}
          >
            {rawNames.map((name, i) => {
              const isLast =
                i === rawNames.length - 1 && group.agents.length === 0;
              return (
                <View key={`cmd:${name}`}>
                  <View style={styles.commandToggleRow}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyMedium">{name.replace(/_/g, ' ')}</Text>
                      <Text
                        variant="bodySmall"
                        style={{ color: theme.colors.onSurfaceVariant }}
                      >
                        Command
                      </Text>
                    </View>
                    <Switch
                      value={commandStates[name] !== false}
                      onValueChange={(val) => handleToggleCommand(name, val)}
                    />
                  </View>
                  {!isLast && <Divider />}
                </View>
              );
            })}
            {group.agents.map((agent, i) => {
              const isLast = i === group.agents.length - 1;
              return (
                <View key={`agent:${agent.agent_name}`}>
                  <View style={styles.commandToggleRow}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyMedium">
                        {agent.agent_name.replace(/_/g, ' ')}
                      </Text>
                      <Text
                        variant="bodySmall"
                        style={{ color: theme.colors.onSurfaceVariant }}
                      >
                        {agent.daemon
                          ? 'Daemon · always running'
                          : `Agent · runs every ${formatInterval(agent.schedule.interval_seconds)}`}
                      </Text>
                    </View>
                    <Switch
                      value={agentStates[agent.agent_name] !== false}
                      onValueChange={(val) => handleToggleAgent(agent.agent_name, val)}
                    />
                  </View>
                  {!isLast && <Divider />}
                </View>
              );
            })}
          </Surface>
        )}

        {group.secrets.length > 0 && (
          <Surface
            style={[
              styles.groupCard,
              { backgroundColor: theme.colors.surfaceVariant },
            ]}
          >
            {shownSecrets(group.secrets).map((secret, i, shown) =>
              renderSecretRow(secret, i === shown.length - 1),
            )}
          </Surface>
        )}

        {group.setupGuide && (
          <Button
            mode="text"
            icon="help-circle-outline"
            onPress={() => setGuideContent({ title: group.serviceName, markdown: group.setupGuide! })}
            style={styles.setupGuideButton}
            compact
          >
            Setup Help
          </Button>
        )}

        {group.auth && (
          <Button
            mode="contained-tonal"
            icon="login"
            onPress={() => handleAuthenticate(group)}
            style={styles.authButton}
          >
            Authenticate with {group.auth.friendly_name ?? group.auth.provider ?? 'Provider'}
          </Button>
        )}
      </View>
    );
  };

  /** Renders an inline warning when the node reported third-party field
   * failures while building this entry's snapshot data. The detail (which
   * fields failed) is in the node log; the badge tells the user "this
   * package is broken, ping the author or reinstall". An `import_failed:`
   * tag (the package's module didn't load at boot) gets the clearer
   * "Failed to load" label. */
  const renderConfigErrorBadge = (errors?: string[]) => {
    const badge = configErrorBadge(errors);
    if (!badge) return null;
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          marginTop: 6,
        }}
      >
        <Icon source="alert-circle-outline" size={14} color={theme.colors.error} />
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.error, flex: 1 }}
          numberOfLines={2}
        >
          {badge.label}
        </Text>
      </View>
    );
  };

  /** Flat command row for the Commands tab. */
  const renderCommandRow = (cmd: CommandSettingsEntry) => {
    const enabled = commandStates[cmd.command_name] !== false;
    const displayName = cmd.command_name.replace(/_/g, ' ');
    const isUninstalling = uninstallingCommand === cmd.command_name;
    const menuKey = `cmd:${cmd.command_name}`;

    if (isUninstalling) {
      return (
        <Surface
          key={cmd.command_name}
          style={[styles.flatCard, { backgroundColor: theme.colors.surface, alignItems: 'center', paddingVertical: 20 }]}
          elevation={1}
        >
          <ActivityIndicator size="small" style={{ marginBottom: 8 }} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Uninstalling {displayName}...
          </Text>
        </Surface>
      );
    }

    return (
      <Surface
        key={cmd.command_name}
        style={[styles.flatCard, { backgroundColor: theme.colors.surface }]}
        elevation={1}
      >
        <View style={styles.flatRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text variant="titleSmall" style={{ fontWeight: '600' }}>
              {displayName}
            </Text>
            {cmd.associated_service ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                from {cmd.associated_service}
              </Text>
            ) : null}
            {cmd.description ? (
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}
                numberOfLines={2}
              >
                {cmd.description}
              </Text>
            ) : null}
            {renderConfigErrorBadge(cmd._errors)}
          </View>
          <Switch
            value={enabled}
            onValueChange={(val) => handleToggleCommand(cmd.command_name, val)}
          />
          <Menu
            visible={openMenu === menuKey}
            onDismiss={() => setOpenMenu(null)}
            anchor={
              <TouchableRipple
                onPress={() => setOpenMenu(menuKey)}
                style={styles.menuAnchor}
              >
                <Icon source="dots-vertical" size={22} color={theme.colors.onSurfaceVariant} />
              </TouchableRipple>
            }
          >
            <Menu.Item
              leadingIcon="delete-outline"
              title="Uninstall"
              onPress={() => handleUninstallCommand(cmd)}
            />
          </Menu>
        </View>
        {cmd.call_context ? (
          <View style={[styles.flatRow, { marginTop: 12 }]}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text variant="bodyMedium">Share with phone calls</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
                {cmd.call_context.description || 'Shares details with the plan when Jarvis makes a call for you.'}
              </Text>
            </View>
            <Switch
              testID={`share-${cmd.command_name}`}
              accessibilityLabel={`Share ${displayName} with phone calls`}
              value={contextSharing[cmd.command_name] !== false}
              onValueChange={(val) => handleToggleContextSharing(cmd.command_name, val)}
            />
          </View>
        ) : null}
      </Surface>
    );
  };

  /** Flat agent row for the Agents tab. */
  const renderAgentCard = (agent: AgentEntry) => {
    const enabled = agentStates[agent.agent_name] !== false;
    const displayName = agent.agent_name.replace(/_/g, ' ');
    const intervalLabel = formatInterval(agent.schedule.interval_seconds);
    const agentSecrets = shownSecrets(agent.secrets ?? []);

    return (
      <View key={agent.agent_name} style={{ marginBottom: 12 }}>
        <Surface
          style={[styles.flatCard, { backgroundColor: theme.colors.surface }]}
          elevation={1}
        >
          <View style={styles.flatRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text variant="titleSmall" style={{ fontWeight: '600' }}>
                {displayName}
              </Text>
              {agent.associated_service ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  from {agent.associated_service}
                </Text>
              ) : null}
              {agent.description ? (
                <Text
                  variant="bodySmall"
                  style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}
                  numberOfLines={2}
                >
                  {agent.description}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 4, fontStyle: 'italic' }}
              >
                {agent.daemon ? 'Always running' : `Runs every ${intervalLabel}`}
              </Text>
              {renderConfigErrorBadge(agent._errors)}
              {agent.unconfigured ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 6,
                  }}
                >
                  <Icon source="alert-circle-outline" size={14} color="#f59e0b" />
                  <Text
                    variant="bodySmall"
                    style={{ color: '#f59e0b', flex: 1 }}
                    numberOfLines={2}
                  >
                    {needsSetupLabel(agent.missing_secrets)}
                  </Text>
                </View>
              ) : null}
              {agent.auto_disabled_reason ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 6,
                  }}
                >
                  <Icon
                    source="electric-switch"
                    size={14}
                    color={theme.colors.error}
                  />
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.error, flex: 1 }}
                    numberOfLines={3}
                  >
                    {agent.auto_disabled_reason}
                  </Text>
                </View>
              ) : null}
            </View>
            <Switch
              value={enabled}
              onValueChange={(val) => handleToggleAgent(agent.agent_name, val)}
            />
          </View>
        </Surface>

        {agentSecrets.length > 0 && (
          <Surface
            style={[
              styles.groupCard,
              { backgroundColor: theme.colors.surfaceVariant, marginTop: 6 },
            ]}
          >
            {agentSecrets.map((secret, i) => {
              const isLast = i === agentSecrets.length - 1;
              // Only user-scoped keys share a slot with the parent service.
              // Agent-specific keys (e.g. CALENDAR_AGENT_USER, scope
              // "integration") stay editable here.
              const owner =
                secret.scope === 'user' ? inheritedUserSecrets.get(secret.key) : undefined;
              return owner
                ? renderInheritedSecretRow(secret, owner, isLast, !enabled)
                : renderSecretRow(secret, isLast, !enabled);
            })}
          </Surface>
        )}
      </View>
    );
  };

  const connectionTypeIcon = (type: string) => {
    switch (type) {
      case 'lan': return 'wifi';
      case 'cloud': return 'cloud';
      case 'hybrid': return 'cloud-sync';
      default: return 'devices';
    }
  };

  const renderDeviceFamilyCard = (family: DeviceFamilyEntry) => {
    const hasSecrets = family.secrets.length > 0;
    const hasConfiguredSecrets = family.secrets.some((s) => s.is_set);
    const menuKey = `df:${family.family_name}`;
    const isUninstalling = uninstallingCommand === family.family_name;

    if (isUninstalling) {
      return (
        <View key={family.family_name} style={styles.groupContainer}>
          <Surface style={{ backgroundColor: theme.colors.surface, alignItems: 'center', paddingVertical: 20, borderRadius: 12, padding: 16 }} elevation={1}>
            <ActivityIndicator size="small" style={{ marginBottom: 8 }} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Uninstalling {family.friendly_name}...
            </Text>
          </Surface>
        </View>
      );
    }

    return (
      <View key={family.family_name} style={styles.groupContainer}>
        <View style={styles.groupHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 }}>
            <Icon source={connectionTypeIcon(family.connection_type)} size={20} color={theme.colors.onSurfaceVariant} />
            <Text variant="titleMedium" style={{ fontWeight: '600' }}>
              {family.friendly_name}
            </Text>
            {family.is_configured && (
              <Icon source="check-circle" size={18} color={theme.colors.primary} />
            )}
          </View>
          <Menu
            visible={openMenu === menuKey}
            onDismiss={() => setOpenMenu(null)}
            anchor={
              <TouchableRipple onPress={() => setOpenMenu(menuKey)} style={styles.menuAnchor}>
                <Icon source="dots-vertical" size={22} color={theme.colors.onSurfaceVariant} />
              </TouchableRipple>
            }
          >
            {hasConfiguredSecrets && householdNodes.length > 0 ? (
              <Menu.Item
                leadingIcon="sync"
                title="Sync to other nodes"
                onPress={() => startSyncFlow({
                  serviceName: family.friendly_name,
                  secrets: family.secrets,
                  auth: family.authentication,
                  commands: [],
                  commandStates: {},
                  agents: [],
                  setupGuide: family.setup_guide,
                  fastPathsByCommand: [],
                })}
              />
            ) : hasConfiguredSecrets ? (
              <Menu.Item
                leadingIcon="sync"
                title="Sync to other nodes"
                onPress={async () => {
                  setOpenMenu(null);
                  const hId = authState.activeHouseholdId;
                  const allNodes = await listNodes(hId ?? undefined);
                  const siblings = allNodes.filter((n) => n.node_id !== nodeId);
                  if (siblings.length === 0) {
                    Alert.alert('No Other Nodes', 'This is the only node in the household.');
                  } else {
                    const withK2 = await Promise.all(
                      siblings.map(async (n) => ({
                        ...n,
                        hasK2: await hasK2(n.node_id),
                      })),
                    );
                    setHouseholdNodes(withK2);
                    setSelectedNodeIds(new Set(withK2.filter((n) => n.hasK2).map((n) => n.node_id)));
                    setSyncGroup({
                      serviceName: family.friendly_name,
                      secrets: family.secrets,
                      auth: family.authentication,
                      commands: [],
                      commandStates: {},
                      agents: [],
                      setupGuide: family.setup_guide,
                      fastPathsByCommand: [],
                    });
                    setSyncStep('nodes');
                  }
                }}
              />
            ) : null}
            <Menu.Item
              leadingIcon="delete-outline"
              title="Uninstall"
              onPress={() => handleUninstallFamily(family)}
            />
          </Menu>
        </View>

        {family.description ? (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8, paddingHorizontal: 4 }}
          >
            {family.description}
          </Text>
        ) : null}

        <View style={{ paddingHorizontal: 4 }}>
          {renderConfigErrorBadge(family._errors)}
        </View>

        {hasSecrets ? (
          <Surface
            style={[
              styles.groupCard,
              { backgroundColor: theme.colors.surfaceVariant },
            ]}
          >
            {shownSecrets(family.secrets).map((secret, i, shown) =>
              renderSecretRow(secret, i === shown.length - 1),
            )}
          </Surface>
        ) : (
          <Surface
            style={[
              styles.groupCard,
              { backgroundColor: theme.colors.surfaceVariant, padding: 16 },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon source="check-circle" size={18} color={theme.colors.primary} />
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                Ready (no configuration needed)
              </Text>
            </View>
          </Surface>
        )}

        {family.setup_guide && (
          <Button
            mode="text"
            icon="help-circle-outline"
            compact
            onPress={() => setGuideContent({ title: family.friendly_name, markdown: family.setup_guide! })}
            style={{ alignSelf: 'flex-start', marginTop: 4 }}
          >
            Setup Help
          </Button>
        )}

        {family.authentication && (
          <Button
            mode="contained-tonal"
            icon="login"
            onPress={() => handleAuthenticateFamily(family)}
            style={styles.authButton}
          >
            Authenticate with {family.authentication.friendly_name ?? family.authentication.provider ?? 'Provider'}
          </Button>
        )}
      </View>
    );
  };

  const headerTitle = onlyTab
    ? `${TAB_TITLES[onlyTab]}${room ? ` · ${room}` : ''}`
    : room ? `${room} Settings` : 'Node Settings';

  const renderContent = () => {
    if (loadState === 'needs_k2') {
      return (
        <View style={styles.center} testID="node-settings-needs-k2">
          <Icon source="key-variant" size={48} color={theme.colors.primary} />
          <Text variant="titleMedium" style={{ marginTop: 16, marginBottom: 8 }}>
            Encryption Key Required
          </Text>
          <Text variant="bodyMedium" style={{ textAlign: 'center', opacity: 0.7, marginBottom: 20, paddingHorizontal: 24 }}>
            This node needs a new encryption key. Generate one to view and edit its settings; other phones will need to set it up again.
          </Text>
          <Button
            mode="contained"
            onPress={provisionAndLoad}
            loading={provisioningK2}
            disabled={provisioningK2}
          >
            Generate Encryption Key
          </Button>
        </View>
      );
    }

    if (loadState === 'loading') {
      return (
        <View style={styles.center} testID="node-settings-loading">
          <ActivityIndicator size="large" />
          <Text style={styles.loadingText}>Requesting settings from node...</Text>
        </View>
      );
    }

    if (loadState === 'error' || loadState === 'timeout') {
      return (
        <View style={styles.center} testID="node-settings-error">
          <Text
            variant="bodyLarge"
            style={{ color: theme.colors.error, textAlign: 'center', marginBottom: 16 }}
          >
            {error}
          </Text>
          <Button mode="contained" onPress={handleRefresh}>
            Retry
          </Button>
        </View>
      );
    }

    const commandSecrets = integrationServiceGroups.flatMap((g) => g.secrets);
    const familySecrets = deviceFamilies.flatMap((f) => f.secrets);
    const allSecrets = [...commandSecrets, ...familySecrets];
    const missingRequired = shownSecrets(allSecrets).filter((s) => s.required && !s.is_set);

    return (
      <View style={{ flex: 1 }}>
        {(bgRefreshing || bgNote) && (
          <View testID="node-settings-bg-status" style={[styles.bgStatus, { backgroundColor: bgNote ? theme.colors.errorContainer : theme.colors.secondaryContainer }]}>
            {bgRefreshing && <ActivityIndicator size={14} />}
            <Text variant="bodySmall" style={{ flex: 1, color: bgNote ? theme.colors.onErrorContainer : theme.colors.onSecondaryContainer }}>
              {bgNote ?? 'Updating from the node\u2026'}
            </Text>
            {bgNote && (
              <Button compact onPress={handleRefresh}>Retry</Button>
            )}
          </View>
        )}
        {!onlyTab && (
        <View style={styles.tabSelectorContainer} testID="node-settings-tabs">
          <SegmentedButtons
            value={tab}
            onValueChange={(v) => setTab(v as Tab)}
            density="small"
            buttons={[
              { value: 'commands', label: 'Commands' },
              { value: 'agents', label: 'Tasks' },
              { value: 'integrations', label: 'Services' },
              { value: 'stored_data', label: 'Data' },
            ]}
          />
        </View>
        )}

        {tab === 'commands' && (
          <ScrollView contentContainerStyle={styles.list}>
            <InfoHelperText text={helpCopy.nodeSettings.commandsTab} />
            {flatCommands.length === 0 ? (
              <View style={styles.emptyTab}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  No commands installed.
                </Text>
              </View>
            ) : (
              <View style={styles.flatListContainer}>
                {flatCommands.map(renderCommandRow)}
              </View>
            )}
          </ScrollView>
        )}

        {tab === 'agents' && (
          <ScrollView contentContainerStyle={styles.list}>
            <InfoHelperText text={helpCopy.nodeSettings.tasksTab} />
            {flatAgents.length === 0 ? (
              <View style={styles.emptyTab}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  No background tasks on this node.
                </Text>
              </View>
            ) : (
              <View style={styles.flatListContainer}>
                {flatAgents.map(renderAgentCard)}
              </View>
            )}
          </ScrollView>
        )}

        {tab === 'integrations' && (
          <ScrollView contentContainerStyle={styles.list}>
            <InfoHelperText text={helpCopy.nodeSettings.servicesTab} />
            {missingRequired.length > 0 && (
              <Surface style={[styles.banner, { backgroundColor: theme.colors.errorContainer }]}>
                <Icon source="alert-circle" size={18} color={theme.colors.error} />
                <Text
                  variant="bodySmall"
                  style={{ color: theme.colors.onErrorContainer, marginLeft: 8, flex: 1 }}
                >
                  {missingRequired.length} required setting{missingRequired.length > 1 ? 's' : ''} not configured
                </Text>
              </Surface>
            )}

            {integrationServiceGroups.length === 0 && deviceFamilies.length === 0 ? (
              <View style={styles.emptyTab}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  No services installed.
                </Text>
              </View>
            ) : (
              <>
                {integrationServiceGroups.map(renderServiceGroup)}

                {deviceFamilies.length > 0 && (
                  <>
                    {integrationServiceGroups.length > 0 && (
                      <View style={[styles.sectionHeader, { flexDirection: 'row', alignItems: 'center' }]}>
                        <Text
                          variant="titleSmall"
                          style={{ color: theme.colors.onSurfaceVariant, fontWeight: '600' }}
                        >
                          Device Protocols
                        </Text>
                        <HelpIcon text={helpCopy.nodeSettings.deviceProtocols} size={16} />
                      </View>
                    )}
                    {deviceFamilies.map(renderDeviceFamilyCard)}
                    <View style={styles.scanButtonContainer}>
                      <Button
                        mode="contained-tonal"
                        icon="radar"
                        onPress={handleScanForDevices}
                      >
                        Scan for Devices
                      </Button>
                    </View>
                  </>
                )}
              </>
            )}

            <Divider style={{ marginTop: 24, marginBottom: 8 }} />
            <Button
              mode="text"
              icon="key-variant"
              compact
              onPress={async () => {
                const kp = await getK2(nodeId);
                if (kp) {
                  setExportKeyPair(kp);
                } else {
                  Alert.alert('No Key', 'No encryption key found for this node.');
                }
              }}
              style={{ alignSelf: 'flex-start', marginLeft: 16 }}
            >
              Export Encryption Key
            </Button>
          </ScrollView>
        )}

        {tab === 'stored_data' && (
          <ScrollView contentContainerStyle={styles.list}>
            <InfoHelperText text={helpCopy.nodeSettings.storedDataTab} />
            {storedDataLoading && storedDataCommands === null ? (
              <View style={styles.emptyTab}>
                <ActivityIndicator />
              </View>
            ) : storedDataError ? (
              <View style={styles.emptyTab}>
                <Text variant="bodyMedium" style={{ color: theme.colors.error, textAlign: 'center' }}>
                  {storedDataError}
                </Text>
                <Button
                  mode="text"
                  onPress={loadStoredDataCommands}
                  style={{ marginTop: 8 }}
                >
                  Retry
                </Button>
              </View>
            ) : storedDataCommands && storedDataCommands.length === 0 ? (
              <View style={styles.emptyTab}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  No commands on this node expose stored data.
                </Text>
              </View>
            ) : storedDataCommands ? (
              <View style={styles.flatListContainer}>
                {[...storedDataCommands]
                  .sort((a, b) => a.command_name.localeCompare(b.command_name))
                  .map((cmd) => (
                    <TouchableRipple
                      key={cmd.command_name}
                      onPress={() =>
                        rootNavigation.navigate('CommandData', {
                          screen: 'DataBrowserRecords',
                          params: { nodeId, commandName: cmd.command_name },
                        })
                      }
                      style={[styles.flatCard, { backgroundColor: theme.colors.surface }]}
                    >
                      <View style={styles.flatRow}>
                        <View style={{ flex: 1, paddingRight: 12 }}>
                          <Text variant="titleSmall" style={{ fontWeight: '600' }}>
                            {cmd.command_name.replace(/_/g, ' ')}
                          </Text>
                          {cmd.mode === 'readonly' ? (
                            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                              Read-only
                            </Text>
                          ) : null}
                        </View>
                        <Icon source="chevron-right" size={24} color={theme.colors.onSurfaceVariant} />
                      </View>
                    </TouchableRipple>
                  ))}
              </View>
            ) : null}
          </ScrollView>
        )}
      </View>
    );
  };

  return (
    <KeyboardSafeView style={styles.container}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title={headerTitle} />
      </Appbar.Header>

      {renderContent()}

      {editingSecret && authState.accessToken && (
        <SecretEditDialog
          visible
          onDismiss={() => setEditingSecret(null)}
          onSaved={handleSecretSaved}
          nodeId={nodeId}
          accessToken={authState.accessToken}
          secretKey={editingSecret.key}
          description={editingSecret.description}
          valueType={editingSecret.valueType}
          scope={editingSecret.scope}
          isSet={editingSecret.isSet}
          currentValue={editingSecret.currentValue}
          enumValues={editingSecret.enumValues}
          presets={editingSecret.presets}
          onPresetsAvailable={handlePresetsAvailable}
          householdMembers={householdMembers}
        />
      )}

      {/* Sync: Node Picker Modal */}
      <Portal>
        <Modal
          visible={syncStep === 'nodes'}
          onDismiss={() => { setSyncStep(null); setSyncGroup(null); }}
          contentContainerStyle={[styles.guideModal, { backgroundColor: theme.colors.surface }]}
        >
          <Text variant="titleLarge" style={{ fontWeight: '600', marginBottom: 4 }}>
            Sync to Other Nodes
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 16 }}>
            Select which nodes should receive {syncGroup?.serviceName} settings.
          </Text>

          <ScrollView style={{ maxHeight: 300 }}>
            {householdNodes.map((n) => (
              <TouchableRipple
                key={n.node_id}
                onPress={() => n.hasK2 && toggleNodeSelection(n.node_id)}
                disabled={!n.hasK2}
              >
                <View style={[styles.syncRow, !n.hasK2 && { opacity: 0.4 }]}>
                  <Checkbox.Android
                    status={selectedNodeIds.has(n.node_id) ? 'checked' : 'unchecked'}
                    onPress={() => n.hasK2 && toggleNodeSelection(n.node_id)}
                    disabled={!n.hasK2}
                  />
                  <NodeKindIcon
                    node={n}
                    size={20}
                    testID={`sync-node-kind-${n.node_id}`}
                    style={{ marginRight: 8 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium">{nodeDisplayName(n)}</Text>
                    {!n.hasK2 && (
                      <Text variant="bodySmall" style={{ color: theme.colors.error }}>
                        K2 not imported — import key first
                      </Text>
                    )}
                  </View>
                </View>
              </TouchableRipple>
            ))}
          </ScrollView>

          <View style={styles.syncActions}>
            <Button onPress={() => { setSyncStep(null); setSyncGroup(null); }}>Cancel</Button>
            <Button mode="contained" onPress={handleNodeSelectionDone}>
              Next
            </Button>
          </View>
        </Modal>
      </Portal>

      {/* Sync: Secret Picker Modal */}
      <Portal>
        <Modal
          visible={syncStep === 'secrets'}
          onDismiss={() => setSyncStep('nodes')}
          contentContainerStyle={[styles.guideModal, { backgroundColor: theme.colors.surface }]}
        >
          <Text variant="titleLarge" style={{ fontWeight: '600', marginBottom: 4 }}>
            Select Settings to Sync
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 16 }}>
            Syncing to {selectedNodeIds.size} node{selectedNodeIds.size > 1 ? 's' : ''}.
          </Text>

          <ScrollView style={{ maxHeight: 300 }}>
            {syncGroup?.secrets.filter((s) => s.is_set).map((secret) => (
              <TouchableRipple key={secret.key} onPress={() => toggleSecretSelection(secret.key)}>
                <View style={styles.syncRow}>
                  <Checkbox.Android
                    status={selectedSecretKeys.has(secret.key) ? 'checked' : 'unchecked'}
                    onPress={() => toggleSecretSelection(secret.key)}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium">{secret.friendly_name ?? secret.key}</Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {secret.is_sensitive ? 'Sensitive' : secret.value || 'Configured'}
                    </Text>
                  </View>
                </View>
              </TouchableRipple>
            ))}
          </ScrollView>

          <View style={styles.syncActions}>
            <Button onPress={() => setSyncStep('nodes')}>Back</Button>
            <Button
              mode="contained"
              onPress={handleSyncExecute}
              loading={syncing}
              disabled={syncing || selectedSecretKeys.size === 0}
            >
              Sync
            </Button>
          </View>
        </Modal>
      </Portal>

      {/* Setup Guide Modal */}
      <Portal>
        <Modal
          visible={guideContent !== null}
          onDismiss={() => setGuideContent(null)}
          contentContainerStyle={[
            styles.guideModal,
            { backgroundColor: theme.colors.surface },
          ]}
        >
          {guideContent && (
            <>
              <View style={styles.guideHeader}>
                <Text variant="titleLarge" style={{ fontWeight: '600', flex: 1 }}>
                  {guideContent.title}
                </Text>
                <Button compact onPress={() => setGuideContent(null)}>
                  Close
                </Button>
              </View>
              <ScrollView style={styles.guideScroll}>
                <Markdown
                  style={{
                    body: { color: theme.colors.onSurface, fontSize: 15 },
                    heading1: { color: theme.colors.onSurface, fontWeight: '700', marginTop: 16 },
                    heading2: { color: theme.colors.onSurface, fontWeight: '600', marginTop: 12 },
                    heading3: { color: theme.colors.onSurface, fontWeight: '600', marginTop: 8 },
                    link: { color: theme.colors.primary },
                    code_inline: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface, borderRadius: 4, paddingHorizontal: 4 },
                    fence: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface, borderRadius: 8, padding: 12 },
                    code_block: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface, borderRadius: 8, padding: 12 },
                    blockquote: {
                      backgroundColor: theme.colors.surfaceVariant,
                      borderLeftColor: theme.colors.primary,
                      borderLeftWidth: 3,
                      marginLeft: 0,
                      marginVertical: 8,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 4,
                    },
                    bullet_list: { marginVertical: 4 },
                    ordered_list: { marginVertical: 4 },
                  }}
                >
                  {guideContent.markdown}
                </Markdown>
              </ScrollView>
            </>
          )}
        </Modal>
      </Portal>

      {/* Export Key Modal */}
      <Portal>
        <Modal
          visible={exportKeyPair !== null}
          onDismiss={() => setExportKeyPair(null)}
          contentContainerStyle={[styles.guideModal, { backgroundColor: theme.colors.surface }]}
        >
          <ScrollView>
            {exportKeyPair && (
              <K2BackupCard
                keyPair={exportKeyPair}
                onDone={() => setExportKeyPair(null)}
              />
            )}
          </ScrollView>
        </Modal>
      </Portal>

      <Snackbar
        visible={showPersonalInfo}
        onDismiss={() => setShowPersonalInfo(false)}
        duration={3000}
      >
        This setting is personal — each household member configures their own.
      </Snackbar>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  bgStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  loadingText: {
    marginTop: 16,
    opacity: 0.6,
  },
  list: {
    paddingBottom: 32,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 12,
  },
  sectionHeader: {
    marginTop: 32,
    marginBottom: -8,
    paddingHorizontal: 20,
  },
  groupContainer: {
    marginTop: 24,
    paddingHorizontal: 16,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  commandToggleCard: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 8,
  },
  commandToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  disabledCard: {
    opacity: 0.4,
  },
  authButton: {
    marginTop: 12,
  },
  scanButtonContainer: {
    paddingHorizontal: 16,
    marginTop: 16,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  secretInfo: {
    flex: 1,
  },
  setupGuideButton: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  guideModal: {
    margin: 20,
    borderRadius: 16,
    padding: 20,
    minHeight: '50%',
    maxHeight: '85%',
  },
  guideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  guideScroll: {
    flexGrow: 0,
  },
  menuAnchor: {
    padding: 8,
    borderRadius: 20,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingRight: 8,
  },
  syncActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 16,
  },
  tabSelectorContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  flatListContainer: {
    paddingHorizontal: 16,
    gap: 8,
  },
  flatCard: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  flatRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  emptyTab: {
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: 32,
  },
});

export default NodeSettingsScreen;
