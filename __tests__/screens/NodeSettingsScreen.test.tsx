import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import NodeSettingsScreen from '../../src/screens/Nodes/NodeSettingsScreen';
import { HelpProvider } from '../../src/components/HelpProvider';
import { lightTheme } from '../../src/theme';

// --- Navigation mocks ---
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockRouteParams = { nodeId: 'node-abc', room: 'kitchen' };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
  useFocusEffect: jest.fn(),
}));

// --- Auth ---
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      accessToken: 'mock-token',
      activeHouseholdId: 'hh-1',
      user: { id: 7 },
    },
  }),
}));

// --- K2 service ---
const mockHasK2 = jest.fn();
const mockGetK2 = jest.fn();
jest.mock('../../src/services/k2Service', () => ({
  hasK2: (...args: unknown[]) => mockHasK2(...args),
  getK2: (...args: unknown[]) => mockGetK2(...args),
  generateK2: jest.fn(),
  storeK2: jest.fn(),
}));

// --- Settings snapshot APIs ---
const mockRequestSettingsSnapshot = jest.fn();
const mockPollSettingsResult = jest.fn();
const mockProvisionK2 = jest.fn();
jest.mock('../../src/api/nodeSettingsApi', () => ({
  requestSettingsSnapshot: (...args: unknown[]) => mockRequestSettingsSnapshot(...args),
  pollSettingsResult: (...args: unknown[]) => mockPollSettingsResult(...args),
  provisionK2ToNode: (...args: unknown[]) => mockProvisionK2(...args),
}));

// --- Snapshot decrypt ---
const mockDecryptSettingsSnapshot = jest.fn();
jest.mock('../../src/services/settingsDecryptService', () => {
  const actual = jest.requireActual('../../src/services/settingsDecryptService');
  return {
    ...actual,
    decryptSettingsSnapshot: (...args: unknown[]) => mockDecryptSettingsSnapshot(...args),
  };
});

// --- Config push ---
const mockEncryptAndPushConfig = jest.fn();
jest.mock('../../src/services/configPushService', () => ({
  encryptAndPushConfig: (...args: unknown[]) => mockEncryptAndPushConfig(...args),
}));

// --- Other API mocks ---
const mockListNodes = jest.fn();
const mockNodeNeedsK2 = jest.fn().mockResolvedValue(false);
jest.mock('../../src/api/nodeApi', () => ({
  listNodes: (...args: unknown[]) => mockListNodes(...args),
  nodeNeedsK2: (...args: unknown[]) => mockNodeNeedsK2(...args),
}));

// --- Stored Data (command-data over MQTT) ---
const mockListCommandData = jest.fn();
jest.mock('../../src/api/commandDataApi', () => ({
  listCommands: (...args: unknown[]) => mockListCommandData(...args),
}));

jest.mock('../../src/api/packageInstallApi', () => ({
  requestUninstall: jest.fn(),
  pollUninstallStatus: jest.fn(),
}));

// --- Household members (user-type secret picker) ---
const mockListHouseholdMembers = jest.fn();
jest.mock('../../src/api/householdApi', () => ({
  listHouseholdMembers: (...args: unknown[]) => mockListHouseholdMembers(...args),
}));

// --- Heavy child components ---
jest.mock('../../src/components/K2QRCode', () => ({
  K2BackupCard: () => null,
}));

// SecretEditDialog is NOT mocked — the user-type secret tests drive the real
// picker through the dialog's save path. It stays unmounted until a secret
// row is pressed, so the other suites are unaffected.

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>
    <HelpProvider>{children}</HelpProvider>
  </PaperProvider>
);

function snapshotWithAgents() {
  return {
    schema_version: 1,
    commands_schema_version: 2,
    commands: [
      {
        command_name: 'control_device',
        description: 'Control HA device',
        secrets: [],
        enabled: true,
        associated_service: 'Home Assistant',
      },
      {
        command_name: 'jokes',
        description: 'Tell a joke',
        secrets: [],
        enabled: true,
      },
    ],
    agents: [
      {
        agent_name: 'ha_snapshot',
        description: 'HA state',
        enabled: true,
        schedule: { interval_seconds: 60, run_on_startup: true },
        associated_service: 'Home Assistant',
      },
      {
        agent_name: 'calendar_alerts',
        description: 'Calendar reminders',
        enabled: false,
        schedule: { interval_seconds: 300, run_on_startup: true },
      },
    ],
    device_families: [],
    device_managers: [],
  };
}

async function renderLoaded(snapshot: ReturnType<typeof snapshotWithAgents>) {
  mockHasK2.mockResolvedValue(true);
  mockRequestSettingsSnapshot.mockResolvedValue({ request_id: 'req-1' });
  mockPollSettingsResult.mockResolvedValue({
    status: 'fulfilled',
    snapshot: { ciphertext: 'ct', nonce: 'n', tag: 't' },
  });
  mockDecryptSettingsSnapshot.mockResolvedValue(snapshot);

  const view = render(<NodeSettingsScreen />, { wrapper });
  await waitFor(() => {
    expect(mockDecryptSettingsSnapshot).toHaveBeenCalled();
  });
  return view;
}

describe('NodeSettingsScreen — three-tab layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders three tabs once the snapshot is loaded', async () => {
    const view = await renderLoaded(snapshotWithAgents());

    await waitFor(() => {
      expect(view.getByText('Commands')).toBeTruthy();
      expect(view.getByText('Tasks')).toBeTruthy();
      expect(view.getByText('Services')).toBeTruthy();
    });
  });

  it('shows commands flat with their parent integration label', async () => {
    const view = await renderLoaded(snapshotWithAgents());

    await waitFor(() => {
      // Commands tab is default — both commands visible, HA command shows parent label.
      expect(view.getByText('control device')).toBeTruthy();
      expect(view.getByText('jokes')).toBeTruthy();
      expect(view.getByText('from Home Assistant')).toBeTruthy();
    });
  });

  it('switching to Agents tab renders agent rows with associated_service', async () => {
    const view = await renderLoaded(snapshotWithAgents());

    await waitFor(() => expect(view.getByText('control device')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });

    await waitFor(() => {
      expect(view.getByText('ha snapshot')).toBeTruthy();
      expect(view.getByText('calendar alerts')).toBeTruthy();
      // associated_service for ha_snapshot
      expect(view.getByText('from Home Assistant')).toBeTruthy();
      // formatInterval output
      expect(view.getByText('Runs every 1 minute')).toBeTruthy();
      expect(view.getByText('Runs every 5 minutes')).toBeTruthy();
    });
  });

  it('toggling an agent pushes config_type "agent_registry" with the agent name', async () => {
    const view = await renderLoaded(snapshotWithAgents());
    await waitFor(() => expect(view.getByText('control device')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });
    await waitFor(() => expect(view.getByText('ha snapshot')).toBeTruthy());

    mockEncryptAndPushConfig.mockResolvedValue(undefined);

    // Two enabled agents render with Switch components. Calendar_alerts is disabled
    // (enabled:false), ha_snapshot is enabled. Find by accessibility role.
    const switches = view.UNSAFE_queryAllByType(
      require('react-native-paper').Switch,
    );
    // Two agents → two switches in the Agents tab.
    expect(switches.length).toBeGreaterThanOrEqual(2);

    // Toggle the first switch (alphabetical sort: calendar_alerts is first).
    await act(async () => {
      switches[0].props.onValueChange(true);
    });

    expect(mockEncryptAndPushConfig).toHaveBeenCalledWith(
      'node-abc',
      'agent_registry',
      { agent_name: 'calendar_alerts', enabled: 'true' },
    );
  });

  it('handles snapshots from older nodes that lack the agents field', async () => {
    const legacy = {
      schema_version: 1,
      commands_schema_version: 2,
      commands: [
        { command_name: 'jokes', description: 'Tell a joke', secrets: [], enabled: true },
      ],
      device_families: [],
      device_managers: [],
      // no `agents` key
    };

    const view = await renderLoaded(legacy as any);

    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });

    await waitFor(() => {
      expect(view.getByText('No background tasks on this node.')).toBeTruthy();
    });
  });

  it('Integrations tab restores per-component toggles for commands AND agents', async () => {
    // HA has 2 commands + 1 agent (matched via associated_service). The
    // integration card needs a toggle for each so users can disable a single
    // component without leaving the tab.
    const snapshot = {
      schema_version: 1,
      commands_schema_version: 2,
      commands: [
        {
          command_name: 'control_device',
          description: 'Control HA device',
          secrets: [],
          enabled: true,
          associated_service: 'Home Assistant',
        },
        {
          command_name: 'get_state',
          description: 'Get HA state',
          secrets: [],
          enabled: true,
          associated_service: 'Home Assistant',
        },
      ],
      agents: [
        {
          agent_name: 'ha_snapshot',
          description: 'HA state',
          enabled: true,
          schedule: { interval_seconds: 60, run_on_startup: true },
          associated_service: 'Home Assistant',
        },
      ],
      device_families: [],
      device_managers: [],
    };

    const view = await renderLoaded(snapshot as any);
    await waitFor(() => expect(view.getByText('control device')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });

    await waitFor(() => {
      // All three components should be listed inside the HA card with toggles.
      expect(view.getByText('Home Assistant')).toBeTruthy();
      expect(view.getByText('control device')).toBeTruthy();
      expect(view.getByText('get state')).toBeTruthy();
      expect(view.getByText('ha snapshot')).toBeTruthy();
      // Type labels disambiguate command vs agent.
      expect(view.getAllByText('Command').length).toBe(2);
      expect(view.getByText('Agent · runs every 1 minute')).toBeTruthy();
    });

    mockEncryptAndPushConfig.mockResolvedValue(undefined);
    const switches = view.UNSAFE_queryAllByType(
      require('react-native-paper').Switch,
    );
    // Disable the agent (last toggle in the integration card) from the
    // Integrations tab — should hit agent_registry, not command_registry.
    const agentSwitch = switches[switches.length - 1];
    await act(async () => {
      agentSwitch.props.onValueChange(false);
    });

    expect(mockEncryptAndPushConfig).toHaveBeenCalledWith(
      'node-abc',
      'agent_registry',
      { agent_name: 'ha_snapshot', enabled: 'false' },
    );
  });

  it('Integrations tab shows empty state when no service groups or families', async () => {
    const noIntegrations = {
      schema_version: 1,
      commands_schema_version: 2,
      // jokes is a standalone command (no associated_service, no secrets) → tier 2,
      // excluded from Integrations tab.
      commands: [
        { command_name: 'jokes', description: 'Tell a joke', secrets: [], enabled: true },
      ],
      agents: [],
      device_families: [],
      device_managers: [],
    };

    const view = await renderLoaded(noIntegrations as any);

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });

    await waitFor(() => {
      expect(view.getByText('No services installed.')).toBeTruthy();
    });
  });
});

describe('NodeSettingsScreen — "Share with phone calls"', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function snapshotWithCallContext() {
    const s = snapshotWithAgents();
    s.commands = [
      ...s.commands,
      {
        command_name: 'get_calendar_events',
        description: 'Read your calendar',
        secrets: [],
        enabled: true,
        call_context: { enabled: false, description: 'Your free and busy times for the next week' },
      } as (typeof s.commands)[number],
    ];
    return s;
  }

  it('shows the switch with what the command shares, only for commands that share', async () => {
    const view = await renderLoaded(snapshotWithCallContext());
    await waitFor(() => expect(view.getByText('get calendar events')).toBeTruthy());

    expect(view.getAllByText('Share with phone calls')).toHaveLength(1);
    expect(view.getByText('Your free and busy times for the next week')).toBeTruthy();
    expect(view.getByTestId('share-get_calendar_events').props.value).toBe(false);
  });

  it('switching it pushes config_type "context_sharing" for that command', async () => {
    const view = await renderLoaded(snapshotWithCallContext());
    await waitFor(() => expect(view.getByText('get calendar events')).toBeTruthy());
    mockEncryptAndPushConfig.mockResolvedValue(undefined);

    await act(async () => {
      fireEvent(view.getByTestId('share-get_calendar_events'), 'valueChange', true);
    });

    expect(mockEncryptAndPushConfig).toHaveBeenCalledWith('node-abc', 'context_sharing', {
      command_name: 'get_calendar_events',
      enabled: 'true',
    });
    expect(view.getByTestId('share-get_calendar_events').props.value).toBe(true);
  });
});

describe('NodeSettingsScreen — agent secret values', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the plain value for a non-sensitive agent secret on the Tasks tab', async () => {
    const snapshot = snapshotWithAgents();
    (snapshot.agents[1] as any).secrets = [
      {
        key: 'EMAIL_ALERT_URGENT_KEYWORDS',
        scope: 'user',
        description: 'Comma-separated urgent keywords',
        value_type: 'string',
        required: false,
        is_sensitive: false,
        is_set: true,
        value: 'urgent,asap',
        friendly_name: 'Urgent Keywords',
      },
      {
        key: 'ICLOUD_PASSWORD',
        scope: 'user',
        description: 'iCloud app password',
        value_type: 'string',
        required: true,
        is_sensitive: true,
        is_set: true,
        friendly_name: 'iCloud Password',
      },
    ];

    const view = await renderLoaded(snapshot);
    await waitFor(() => expect(view.getByText('control device')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });

    await waitFor(() => {
      // Non-sensitive secret with a value → the value itself is shown,
      // exactly like the Services-tab command cards.
      expect(view.getByText('Urgent Keywords')).toBeTruthy();
      expect(view.getByText('urgent,asap')).toBeTruthy();
      // Sensitive-but-set secret stays masked as "Configured".
      expect(view.getByText('iCloud Password')).toBeTruthy();
      expect(view.getByText('Configured')).toBeTruthy();
    });
  });
});

describe('NodeSettingsScreen — "user" value_type secrets', () => {
  const members = [
    { user_id: 7, username: 'alex', email: 'alex@example.com', role: 'admin' },
    { user_id: 8, username: 'sam', email: 'sam@example.com', role: 'member' },
  ];

  const userSecret = {
    key: 'EMAIL_AGENT_USER',
    scope: 'integration',
    description: 'Who the email agents run as and notify',
    value_type: 'user',
    required: false,
    is_sensitive: false,
    is_set: false,
    friendly_name: 'Runs As',
  };

  function emailSnapshot(secret: Record<string, unknown>) {
    return {
      schema_version: 1,
      commands_schema_version: 2,
      commands: [
        {
          command_name: 'check_email',
          description: 'Check email',
          secrets: [secret],
          enabled: true,
          associated_service: 'Email',
        },
      ],
      agents: [],
      device_families: [],
      device_managers: [],
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('previews the member name instead of the raw stored id', async () => {
    mockListHouseholdMembers.mockResolvedValue(members);

    const view = await renderLoaded(
      emailSnapshot({ ...userSecret, is_set: true, value: '7' }) as any,
    );

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });

    await waitFor(() => {
      expect(mockListHouseholdMembers).toHaveBeenCalledWith('hh-1', 'mock-token');
      expect(view.getByText('alex')).toBeTruthy();
      // The raw id must not leak into the row preview.
      expect(view.queryByText('7')).toBeNull();
    });
  });

  it('falls back to "User {id}" when the members fetch fails', async () => {
    mockListHouseholdMembers.mockRejectedValue(new Error('auth down'));

    const view = await renderLoaded(
      emailSnapshot({ ...userSecret, is_set: true, value: '7' }) as any,
    );

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });

    await waitFor(() => {
      expect(view.getByText('User 7')).toBeTruthy();
    });
  });

  it('renders the member picker and saving sends the selected id', async () => {
    mockListHouseholdMembers.mockResolvedValue(members);
    mockEncryptAndPushConfig.mockResolvedValue(undefined);

    const view = await renderLoaded(emailSnapshot(userSecret) as any);

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await waitFor(() => expect(view.getByText('Runs As')).toBeTruthy());
    // Members must be loaded before opening the editor so the picker has options.
    await waitFor(() => expect(mockListHouseholdMembers).toHaveBeenCalled());

    // Open the editor for the user-type secret.
    await act(async () => {
      fireEvent.press(view.getByText('Runs As'));
    });
    await waitFor(() => expect(view.getByText('Select a person')).toBeTruthy());

    // Pick a member by display name.
    await act(async () => {
      fireEvent.press(view.getByText('Select a person'));
    });
    await waitFor(() => expect(view.getByText('sam')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByText('sam'));
    });

    await act(async () => {
      fireEvent.press(view.getByText('Save'));
    });

    await waitFor(() => {
      expect(mockEncryptAndPushConfig).toHaveBeenCalledWith(
        'node-abc',
        'settings:secrets',
        { EMAIL_AGENT_USER: '8' },
      );
    });
  });

  it('keeps the page (and its scroll position) after a save, reloading in the background', async () => {
    mockListHouseholdMembers.mockResolvedValue(members);
    mockEncryptAndPushConfig.mockResolvedValue(undefined);
    const view = await renderLoaded(emailSnapshot(userSecret) as any);
    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await waitFor(() => expect(mockListHouseholdMembers).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(view.getByText('Runs As'));
    });
    await act(async () => {
      fireEvent.press(view.getByText('Select a person'));
    });
    await act(async () => {
      fireEvent.press(view.getByText('sam'));
    });
    // The node takes its time with the reload.
    mockPollSettingsResult.mockResolvedValue({ status: 'pending' });
    await act(async () => {
      fireEvent.press(view.getByText('Save'));
    });

    await waitFor(() => expect(view.getByTestId('node-settings-bg-status')).toBeTruthy());
    // The list stays mounted: no full-page spinner, the edited row is still there.
    expect(view.queryByTestId('node-settings-loading')).toBeNull();
    expect(view.getByText('Runs As')).toBeTruthy();
  });
});

describe('NodeSettingsScreen — package health badges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows an amber Needs setup badge for unconfigured agents on the Tasks tab', async () => {
    const snapshot = snapshotWithAgents();
    (snapshot.agents[1] as any).unconfigured = true;
    (snapshot.agents[1] as any).missing_secrets = ['ICLOUD_PASSWORD'];

    const view = await renderLoaded(snapshot);
    await waitFor(() => expect(view.getByText('control device')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });

    await waitFor(() => {
      expect(view.getByText('Needs setup — missing ICLOUD_PASSWORD')).toBeTruthy();
      // The unconfigured agent stays listed alongside the healthy one.
      expect(view.getByText('calendar alerts')).toBeTruthy();
      expect(view.getByText('ha snapshot')).toBeTruthy();
    });
  });

  it('labels entries with an import_failed tag as Failed to load', async () => {
    const snapshot = snapshotWithAgents();
    (snapshot.commands[1] as any)._errors = ['import_failed: cannot import name JarvisInbox'];

    const view = await renderLoaded(snapshot);

    await waitFor(() => {
      expect(view.getByText('Failed to load')).toBeTruthy();
    });
  });

  it('keeps the configuration-error label for field-level _errors tags', async () => {
    const snapshot = snapshotWithAgents();
    (snapshot.commands[1] as any)._errors = ['required_secrets'];

    const view = await renderLoaded(snapshot);

    await waitFor(() => {
      expect(view.getByText('Configuration error: required_secrets')).toBeTruthy();
    });
  });
});

// A user-scoped secret declared by both a command and its agent resolves to a
// single slot on the node, so the agent is already using the command's
// credential. The node builds agent secrets with no user context, so those
// entries always come back is_set:false — rendering them as editable made the
// agent card show blank "Calendar Type"/"Username" fields that looked broken.
describe('NodeSettingsScreen — agent secrets inherited from the parent service', () => {
  const members = [
    { user_id: 7, username: 'alex', email: 'alex@example.com', role: 'admin' },
  ];

  // Mirrors the real shapes: the command declares friendly names and
  // is_sensitive=False for CALENDAR_TYPE; the agent re-declares the same keys
  // bare (SDK default is_sensitive=True, no friendly_name) and the node
  // reports them unset because it resolved them with user_id=None.
  function calendarSnapshot() {
    return {
      schema_version: 1,
      commands_schema_version: 2,
      commands: [
        {
          command_name: 'get_calendar_events',
          description: 'Read calendar',
          enabled: true,
          associated_service: 'Calendar',
          secrets: [
            {
              key: 'CALENDAR_TYPE',
              scope: 'user',
              description: 'Type of calendar service (icloud, google)',
              value_type: 'string',
              required: true,
              is_sensitive: false,
              is_set: true,
              value: 'icloud',
              friendly_name: 'Calendar Type',
            },
            {
              key: 'CALENDAR_USERNAME',
              scope: 'user',
              description: 'Username/Apple ID for calendar service',
              value_type: 'string',
              required: true,
              is_sensitive: true,
              is_set: true,
              friendly_name: 'Username',
            },
          ],
        },
      ],
      agents: [
        {
          agent_name: 'calendar_alerts',
          description: 'Calendar reminders',
          enabled: true,
          schedule: { interval_seconds: 300, run_on_startup: true },
          associated_service: 'Calendar',
          secrets: [
            {
              key: 'CALENDAR_TYPE',
              scope: 'user',
              description: 'Type of calendar service (icloud, google)',
              value_type: 'string',
              required: false,
              is_sensitive: true,
              is_set: false,
            },
            {
              key: 'CALENDAR_USERNAME',
              scope: 'user',
              description: 'Username/Apple ID for calendar service',
              value_type: 'string',
              required: false,
              is_sensitive: true,
              is_set: false,
            },
            {
              key: 'CALENDAR_AGENT_USER',
              scope: 'integration',
              description: 'The household member whose calendar this agent watches.',
              value_type: 'user',
              required: false,
              is_sensitive: false,
              is_set: false,
              friendly_name: 'Watch user',
            },
          ],
        },
      ],
      device_families: [],
      device_managers: [],
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockListHouseholdMembers.mockResolvedValue(members);
  });

  async function openTasksTab() {
    const view = await renderLoaded(calendarSnapshot() as any);
    await waitFor(() => expect(view.getByText('get calendar events')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });
    return view;
  }

  it('shows shared user-scoped secrets as configured by the parent service', async () => {
    const view = await openTasksTab();

    await waitFor(() => {
      // The command's friendly names win over the agent's bare keys.
      expect(view.getByText('Calendar Type')).toBeTruthy();
      expect(view.getByText('Username')).toBeTruthy();
      expect(view.getAllByText('Configured in Calendar')).toHaveLength(2);
      // The agent's own is_set:false must not surface as a call to action.
      expect(view.queryByText('Required')).toBeNull();
      expect(view.queryByText('CALENDAR_TYPE')).toBeNull();
    });
  });

  it('inherited rows are read-only — tapping one opens no edit dialog', async () => {
    const view = await openTasksTab();
    await waitFor(() => expect(view.getByText('Calendar Type')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByText('Calendar Type'));
    });

    // SecretEditDialog titles itself with the raw key.
    expect(view.queryByText('CALENDAR_TYPE')).toBeNull();
    expect(view.queryByText('Value')).toBeNull();
  });

  it('agent-specific secrets stay editable', async () => {
    const view = await openTasksTab();
    await waitFor(() => expect(view.getByText('Watch user')).toBeTruthy());

    // Not user-scoped, so it owns its own slot and must remain tappable.
    await act(async () => {
      fireEvent.press(view.getByText('Watch user'));
    });

    await waitFor(() => {
      expect(view.getByText('CALENDAR_AGENT_USER')).toBeTruthy();
    });
  });

  it('reports the shared secret as unconfigured when the service has not set it', async () => {
    const snapshot = calendarSnapshot();
    snapshot.commands[0].secrets[0].is_set = false;
    delete (snapshot.commands[0].secrets[0] as { value?: string }).value;

    mockHasK2.mockResolvedValue(true);
    mockRequestSettingsSnapshot.mockResolvedValue({ request_id: 'req-1' });
    mockPollSettingsResult.mockResolvedValue({
      status: 'fulfilled',
      snapshot: { ciphertext: 'ct', nonce: 'n', tag: 't' },
    });
    mockDecryptSettingsSnapshot.mockResolvedValue(snapshot);

    const view = render(<NodeSettingsScreen />, { wrapper });
    await waitFor(() => expect(view.getByText('get calendar events')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByText('Tasks'));
    });

    await waitFor(() => {
      expect(view.getByText('Set this up in Calendar')).toBeTruthy();
    });
  });
});

describe('NodeSettingsScreen — desktop agents', () => {
  const DESKTOP_ROW = { node_id: 'node-abc', room: 'kitchen', node_kind: 'desktop', install_mode: 'desktop-agent' };
  const PI_ROW = { node_id: 'pi-2', room: 'Bedroom', node_kind: null, install_mode: 'tarball' };
  const AGENT_ROW = { node_id: 'agent-3', room: 'Office PC', node_kind: 'desktop', install_mode: 'desktop-agent' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('Stored Data on a computer that does not answer says so in computer terms', async () => {
    mockListNodes.mockResolvedValue([DESKTOP_ROW]);
    mockListCommandData.mockRejectedValue({ response: { status: 504, data: {} } });
    const view = await renderLoaded(snapshotWithAgents());
    await waitFor(() => expect(mockListNodes).toHaveBeenCalledWith('hh-1'));

    await act(async () => {
      fireEvent.press(view.getByText('Data'));
    });

    await view.findByText(/This computer didn't answer/);
    expect(mockListCommandData).toHaveBeenCalledWith('node-abc');
    // It does not keep re-asking a computer that isn't answering…
    expect(mockListCommandData).toHaveBeenCalledTimes(1);

    // …until the user taps Retry.
    mockListCommandData.mockResolvedValue([]);
    await act(async () => {
      fireEvent.press(view.getByText('Retry'));
    });
    await view.findByText('No commands on this node expose stored data.');
    expect(mockListCommandData).toHaveBeenCalledTimes(2);
  });

  it('Stored Data keeps the Pi wording for a Pi', async () => {
    mockListNodes.mockResolvedValue([{ ...DESKTOP_ROW, node_kind: null, install_mode: 'tarball' }]);
    mockListCommandData.mockRejectedValue({ response: { status: 504, data: {} } });
    const view = await renderLoaded(snapshotWithAgents());
    await waitFor(() => expect(mockListNodes).toHaveBeenCalled());

    await act(async () => {
      fireEvent.press(view.getByText('Data'));
    });

    await view.findByText('Node did not respond. It may be offline.');
  });

  it('the Sync node picker shows the robot for a computer and the Raspberry Pi for a Pi', async () => {
    mockListNodes.mockResolvedValue([DESKTOP_ROW, PI_ROW, AGENT_ROW]);
    const snapshot = {
      ...snapshotWithAgents(),
      commands: [
        {
          command_name: 'get_weather',
          description: 'Weather',
          associated_service: 'Weather',
          enabled: true,
          secrets: [
            {
              key: 'WEATHER_API_KEY',
              scope: 'integration',
              value_type: 'string',
              is_sensitive: true,
              required: true,
              is_set: true,
              description: 'API key',
            },
          ],
        },
      ],
      agents: [],
    };
    const view = await renderLoaded(snapshot as any);

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await view.findByText('Weather');
    // The group's overflow menu → "Sync to other nodes".
    const anchors = view.UNSAFE_getAllByProps({ source: 'dots-vertical' });
    await act(async () => {
      fireEvent.press(anchors[0]);
    });
    await act(async () => {
      fireEvent.press(await view.findByText('Sync to other nodes'));
    });

    const agent = await view.findByTestId('sync-node-kind-agent-3');
    expect(agent.props.accessibilityLabel).toBe('Computer');
    expect(view.getByTestId('sync-node-kind-pi-2').props.accessibilityLabel).toBe('Raspberry Pi');
  });
});

describe('NodeSettingsScreen — Sync of a mixed service', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends shared secrets without a user and personal secrets tagged with the user, as two pushes', async () => {
    mockListNodes.mockResolvedValue([
      { node_id: 'node-abc', room: 'kitchen', install_mode: 'tarball' },
      { node_id: 'pi-2', room: 'Bedroom', install_mode: 'tarball' },
    ]);
    mockEncryptAndPushConfig.mockResolvedValue(undefined);
    const alertSpy = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
    const snapshot = {
      ...snapshotWithAgents(),
      agents: [],
      commands: [
        {
          command_name: 'get_calendar',
          description: 'Calendar',
          associated_service: 'Calendar',
          enabled: true,
          secrets: [
            { key: 'CAL_URL', scope: 'integration', value_type: 'string', is_sensitive: false,
              required: true, is_set: true, value: 'https://cal', description: 'Server' },
            { key: 'CAL_PASSWORD', scope: 'user', value_type: 'string', is_sensitive: false,
              required: true, is_set: true, value: 'pw', description: 'Password' },
          ],
        },
      ],
    };
    const view = await renderLoaded(snapshot as any);

    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await view.findByText('Calendar');
    await act(async () => {
      fireEvent.press(view.UNSAFE_getAllByProps({ source: 'dots-vertical' })[0]);
    });
    await act(async () => {
      fireEvent.press(await view.findByText('Sync to other nodes'));
    });
    await view.findByTestId('sync-node-kind-pi-2');
    await act(async () => {
      fireEvent.press(view.getByText('Next'));
    });
    await act(async () => {
      fireEvent.press(await view.findByText('Sync'));
    });

    await waitFor(() => expect(mockEncryptAndPushConfig).toHaveBeenCalledTimes(2));
    expect(mockEncryptAndPushConfig).toHaveBeenNthCalledWith(1, 'pi-2', 'settings:secrets', {
      CAL_URL: 'https://cal',
    });
    expect(mockEncryptAndPushConfig).toHaveBeenNthCalledWith(2, 'pi-2', 'settings:secrets', {
      CAL_PASSWORD: 'pw',
      __user_id__: '7',
    });
    expect(alertSpy).toHaveBeenCalledWith('Sync Complete', 'Settings synced to 1 node.');
    alertSpy.mockRestore();
  });

  it('applying preset defaults splits shared and personal keys the same way', async () => {
    mockEncryptAndPushConfig.mockResolvedValue(undefined);
    const alertSpy = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
    const snapshot = {
      ...snapshotWithAgents(),
      agents: [],
      commands: [
        {
          command_name: 'get_mail',
          description: 'Mail',
          associated_service: 'Mail',
          enabled: true,
          secrets: [
            { key: 'MAIL_PROVIDER', friendly_name: 'Provider', scope: 'user', value_type: 'string',
              is_sensitive: false, required: true, is_set: true, value: 'gmail', description: 'Provider',
              enum_values: ['gmail'],
              presets: { gmail: { MAIL_HOST: 'imap.gmail.com', MAIL_USER_FOLDER: 'INBOX' } } },
            { key: 'MAIL_HOST', scope: 'integration', value_type: 'string', is_sensitive: false,
              required: true, is_set: false, description: 'Host' },
            { key: 'MAIL_USER_FOLDER', scope: 'user', value_type: 'string', is_sensitive: false,
              required: true, is_set: false, description: 'Folder' },
          ],
        },
      ],
    };
    const view = await renderLoaded(snapshot as any);
    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await act(async () => {
      fireEvent.press(await view.findByText('Provider'));
    });
    await act(async () => {
      fireEvent.press(view.getByText('Save'));
    });
    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith('Apply Defaults?', expect.any(String), expect.any(Array)),
    );
    mockEncryptAndPushConfig.mockClear();
    const buttons = alertSpy.mock.calls.find((c) => c[0] === 'Apply Defaults?')![2] as any[];
    await act(async () => {
      await buttons.find((b) => b.text === 'Apply').onPress();
    });

    expect(mockEncryptAndPushConfig).toHaveBeenCalledTimes(2);
    expect(mockEncryptAndPushConfig).toHaveBeenNthCalledWith(1, 'node-abc', 'settings:secrets', {
      MAIL_HOST: 'imap.gmail.com',
    });
    expect(mockEncryptAndPushConfig).toHaveBeenNthCalledWith(2, 'node-abc', 'settings:secrets', {
      MAIL_USER_FOLDER: 'INBOX',
      __user_id__: '7',
    });
    alertSpy.mockRestore();
  });
});


describe('NodeSettingsScreen — a node whose key was reset', () => {
  const { generateK2, storeK2 } = jest.requireMock('../../src/services/k2Service');

  beforeEach(() => {
    jest.clearAllMocks();
    mockHasK2.mockResolvedValue(true); // this phone still holds the old key
    mockRequestSettingsSnapshot.mockResolvedValue({ request_id: 'req-1' });
    mockPollSettingsResult.mockResolvedValue({
      status: 'fulfilled',
      snapshot: { ciphertext: 'ct', nonce: 'n', tag: 't' },
    });
    mockDecryptSettingsSnapshot.mockResolvedValue(snapshotWithAgents());
  });

  it('offers a new key instead of asking the node, and Generate replaces the old one', async () => {
    // Stays true: the node's heartbeat clears it only seconds after the new key lands.
    mockNodeNeedsK2.mockResolvedValue(true);
    const pair = { k2: 'new', kid: 'k2-new', nodeId: 'node-abc', createdAt: '2026-12-06T00:00:00Z' };
    generateK2.mockResolvedValue(pair);
    mockProvisionK2.mockResolvedValue(undefined);

    const { findByTestId, getByText } = render(<NodeSettingsScreen />, { wrapper });

    await findByTestId('node-settings-needs-k2');
    expect(getByText(/needs a new encryption key/)).toBeTruthy();
    expect(mockNodeNeedsK2).toHaveBeenCalledWith('node-abc');
    expect(mockRequestSettingsSnapshot).not.toHaveBeenCalled();

    fireEvent.press(getByText('Generate Encryption Key'));

    await waitFor(() => expect(mockDecryptSettingsSnapshot).toHaveBeenCalled(), { timeout: 3000 });
    expect(mockProvisionK2).toHaveBeenCalledWith('node-abc', 'new', 'k2-new', '2026-12-06T00:00:00Z');
    expect(storeK2).toHaveBeenCalledWith(pair);
    expect(mockRequestSettingsSnapshot).toHaveBeenCalledWith('node-abc');
  });

  it('loads as before when the node still has its key', async () => {
    mockNodeNeedsK2.mockResolvedValue(false);

    const { queryByTestId } = render(<NodeSettingsScreen />, { wrapper });

    await waitFor(() => expect(mockDecryptSettingsSnapshot).toHaveBeenCalled());
    expect(queryByTestId('node-settings-needs-k2')).toBeNull();
  });
});

describe('NodeSettingsScreen — show_when', () => {
  const field = (key: string, over: Record<string, unknown> = {}) => ({
    key, scope: 'integration', description: '', value_type: 'string', required: true,
    is_sensitive: false, is_set: false, friendly_name: key, ...over,
  });

  function emailSnapshot(provider: string) {
    return {
      schema_version: 1,
      commands_schema_version: 2,
      commands: [
        {
          command_name: 'check_email',
          description: 'Check email',
          secrets: [
            field('EMAIL_PROVIDER', { is_set: true, value: provider, enum_values: ['gmail', 'imap'] }),
            field('IMAP_HOST', { is_set: true, value: 'mail.example.com', show_when: { EMAIL_PROVIDER: ['imap'] } }),
          ],
          enabled: true,
          associated_service: 'Email',
        },
      ],
      agents: [],
      device_families: [],
      device_managers: [],
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['gmail', false],
    ['imap', true],
  ])('with provider %s, the IMAP field is shown: %s', async (provider, shown) => {
    const view = await renderLoaded(emailSnapshot(provider) as any);
    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await waitFor(() => expect(view.getByText('EMAIL_PROVIDER')).toBeTruthy());
    expect(view.queryByText('IMAP_HOST') !== null).toBe(shown);
  });

  it.each([
    ['gmail', false],
    ['imap', true],
  ])('with provider %s and IMAP_HOST unset, the required banner shows: %s', async (provider, banner) => {
    const snap = emailSnapshot(provider);
    snap.commands[0].secrets[1] = field('IMAP_HOST', { show_when: { EMAIL_PROVIDER: ['imap'] } });
    const view = await renderLoaded(snap as any);
    await act(async () => {
      fireEvent.press(view.getByText('Services'));
    });
    await waitFor(() => expect(view.getByText('EMAIL_PROVIDER')).toBeTruthy());
    expect(view.queryByText('1 required setting not configured') !== null).toBe(banner);
  });
});
