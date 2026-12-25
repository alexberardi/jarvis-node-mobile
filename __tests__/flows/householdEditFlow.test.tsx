import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import HouseholdEditScreen from '../../src/screens/Settings/HouseholdEditScreen';
import { lightTheme } from '../../src/theme';
import authApi from '../../src/api/authApi';
import { getHouseholdSettings, setHouseholdSetting } from '../../src/api/householdSettingsApi';

const DEFAULT_VOICE = 'Warm and folksy default voice.';

// L1 FLOW INTEGRATION — the Household admin surface (no prior coverage): the
// admin-gated rename (PATCH + household refresh) and the settings sections; members,
// invites and leave moved to the People screen (__tests__/screens/PeopleScreen.test.tsx).
// Real screen + real state; nav/route are props, only the authApi axios client + auth context are mocked.

jest.mock('../../src/api/authApi', () => ({
  __esModule: true,
  default: { get: jest.fn(), patch: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

jest.mock('../../src/api/householdSettingsApi', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/api/householdSettingsApi'),
  getHouseholdSettings: jest.fn(() =>
    Promise.resolve({
      'web_search.enabled': false,
      'household.location': '',
      'persona.household_prompt': '',
    }),
  ),
  setHouseholdSetting: jest.fn(() => Promise.resolve()),
  getHouseholdTimezone: jest.fn(() =>
    Promise.resolve({ household_id: 'hh-1', timezone: 'America/Chicago', source: 'node', node_timezone: 'America/Chicago' }),
  ),
  getPersonaPresets: jest.fn(() =>
    Promise.resolve({
      presets: [
        { id: 'warm_folksy', label: 'Warm & folksy', text: 'Warm and folksy default voice.' },
        { id: 'dry_witty', label: 'Dry & witty', text: 'Dry and witty.' },
      ],
      default_preset_id: 'warm_folksy',
      default_text: 'Warm and folksy default voice.',
      max_chars: 2000,
    }),
  ),
}));

const mockFetchHouseholds = jest.fn();
let mockAuthState: any;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: mockAuthState, fetchHouseholds: mockFetchHouseholds }),
}));

const ME = { user_id: 1, username: 'me', email: 'me@test.com', role: 'admin' };
const BOB = { user_id: 2, username: 'bob', email: 'bob@test.com', role: 'member' };
const INVITE = {
  id: 10,
  code: 'ABC123',
  default_role: 'member',
  max_uses: null,
  use_count: 0,
  expires_at: '2999-01-01T00:00:00Z',
  revoked: false,
  created_at: '2026-01-01T00:00:00Z',
};

const HEADERS = { headers: { Authorization: 'Bearer tok' } };

const get = authApi.get as jest.Mock;
const patch = authApi.patch as jest.Mock;
const post = authApi.post as jest.Mock;
const del = authApi.delete as jest.Mock;

// The caller's role comes from the members list: wait for it before asserting what the role allows.
const membersLoaded = () => act(async () => { await Promise.all(get.mock.results.map((r) => r.value)); });

const makeNav = () => ({ goBack: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() }) as any;

const renderScreen = (members = [ME, BOB], invites = [INVITE], nav = makeNav()) => {
  get.mockImplementation((url: string) => {
    if (url.includes('/members')) return Promise.resolve({ data: members });
    if (url.includes('/invites')) return Promise.resolve({ data: invites });
    return Promise.resolve({ data: [] });
  });
  const utils = render(
    <PaperProvider theme={lightTheme}>
      <HouseholdEditScreen
        navigation={nav}
        route={{ params: { householdId: 'hh-1', householdName: 'Home' }, key: 'k', name: 'HouseholdEdit' } as any}
      />
    </PaperProvider>,
  );
  return { ...utils, nav };
};

describe('Household edit — flow integration (rename, settings)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = {
      accessToken: 'tok',
      user: { id: 1, email: 'me@test.com' },
      households: [{ id: 'hh-1' }, { id: 'hh-2' }], // length > 1 → canLeave
    };
    patch.mockResolvedValue({ data: {} });
    del.mockResolvedValue({ data: {} });
    post.mockResolvedValue({ data: { ...INVITE, id: 11, code: 'NEW999', default_role: 'power_user' } });
  });

  it('admin rename → PATCH /households/:id then refreshes households', async () => {
    const utils = renderScreen();
    await utils.findByTestId('household-save-name'); // Save renders only once isAdmin resolves

    fireEvent.changeText(utils.getByTestId('household-name-input'), 'Beach House');
    await act(async () => {
      fireEvent.press(utils.getByTestId('household-save-name'));
    });

    expect(patch).toHaveBeenCalledWith('/households/hh-1', { name: 'Beach House' }, HEADERS);
    expect(mockFetchHouseholds).toHaveBeenCalled();
  });

  it('admin toggles web search on → PUT household setting', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    const utils = renderScreen();
    const toggle = await utils.findByTestId('household-web-search-toggle');

    await act(async () => {
      fireEvent(toggle, 'valueChange', true);
    });

    expect(setSetting).toHaveBeenCalledWith('hh-1', 'web_search.enabled', true);
  });

  // D19: per-household memory opt-out — the master toggle and "learn from voice".
  it('shows both memory toggles (default on) and an admin can turn learning off', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const master = await utils.findByTestId('household-memory-toggle');
    const learn = utils.getByTestId('household-memory-extraction-toggle');
    expect(master.props.value).toBe(true);
    expect(learn.props.value).toBe(true);

    await act(async () => {
      fireEvent(learn, 'valueChange', false);
    });

    expect(setSetting).toHaveBeenCalledWith('hh-1', 'memory.extraction_enabled', false);
    expect(utils.getByTestId('household-memory-extraction-toggle').props.value).toBe(false);
  });

  it('reflects saved memory values; learning is off and locked while memory is off', async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
      'web_search.enabled': false,
      'household.location': '',
      'persona.household_prompt': '',
      'memory.enabled': false,
      'memory.extraction_enabled': true,
    });
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const master = await utils.findByTestId('household-memory-toggle');
    await waitFor(() => expect(master.props.value).toBe(false));
    const learn = utils.getByTestId('household-memory-extraction-toggle');
    expect(learn.props.value).toBe(false);
    expect(learn.props.disabled).toBe(true);

    await act(async () => {
      fireEvent(utils.getByTestId('household-memory-toggle'), 'valueChange', true);
    });
    expect(setSetting).toHaveBeenCalledWith('hh-1', 'memory.enabled', true);
  });

  it('reverts a memory toggle and alerts when the write fails', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockRejectedValueOnce({ response: { data: { detail: 'Household admin required' } } });
    const alertSpy = jest.spyOn(Alert, 'alert');
    const utils = renderScreen();
    const master = await utils.findByTestId('household-memory-toggle');

    await act(async () => {
      fireEvent(master, 'valueChange', false);
    });

    expect(alertSpy).toHaveBeenCalledWith('Error', 'Household admin required');
    expect(utils.getByTestId('household-memory-toggle').props.value).toBe(true);
    alertSpy.mockRestore();
  });

  // Location biases business lookups — a search for "Tony's Pizzeria" once
  // resolved to a Maryland listing for a New Jersey household and the call
  // went to the wrong business.
  it('admin sets the household location → PUT trimmed value', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const input = await utils.findByTestId('household-location-input');

    await act(async () => {
      fireEvent.changeText(input, '  Springfield, IL 62704  ');
    });
    await act(async () => {
      fireEvent.press(utils.getByTestId('household-save-location'));
    });

    expect(setSetting).toHaveBeenCalledWith('hh-1', 'household.location', 'Springfield, IL 62704');
  });

  // Typing alone must not write — the Save button is the only committer, same
  // as the household name field.
  it('editing the location without pressing Save writes nothing', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const input = await utils.findByTestId('household-location-input');

    await act(async () => {
      fireEvent.changeText(input, 'Springfield, IL 62704');
    });
    await act(async () => {
      fireEvent(input, 'blur');
    });

    expect(setSetting).not.toHaveBeenCalled();
  });

  it('leaving the location untouched keeps Save disabled and writes nothing', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const save = await utils.findByTestId('household-save-location');

    expect(save).toBeDisabled();

    await act(async () => {
      fireEvent.press(save);
    });

    expect(setSetting).not.toHaveBeenCalled();
  });

  // The "Voice" persona — the household's speaking style. Shapes tone only; the
  // backend fences it off from tool-calling.
  it('admin edits the voice → PUT trimmed persona.household_prompt', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const input = await utils.findByTestId('household-persona-input');
    await act(async () => {
      fireEvent.changeText(input, '  Be dry and witty.  ');
    });
    await act(async () => {
      fireEvent.press(utils.getByTestId('household-save-persona'));
    });
    expect(setSetting).toHaveBeenCalledWith('hh-1', 'persona.household_prompt', 'Be dry and witty.');
  });

  it('tapping a starter chip loads its voice into the box (unsaved)', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const chip = await utils.findByTestId('persona-preset-dry_witty');
    await act(async () => {
      fireEvent.press(chip);
    });
    expect(utils.getByTestId('household-persona-input').props.value).toBe('Dry and witty.');
    expect(setSetting).not.toHaveBeenCalled();
  });

  it('the default starter restores the default voice (reset)', async () => {
    const utils = renderScreen();
    const input = await utils.findByTestId('household-persona-input');
    await act(async () => {
      fireEvent.changeText(input, 'Something custom.');
    });
    await act(async () => {
      fireEvent.press(utils.getByTestId('persona-preset-warm_folksy'));
    });
    expect(utils.getByTestId('household-persona-input').props.value).toBe(DEFAULT_VOICE);
  });

  it('leaving the voice untouched keeps Save disabled and writes nothing', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const utils = renderScreen();
    const save = await utils.findByTestId('household-save-persona');
    expect(save).toBeDisabled();
    await act(async () => {
      fireEvent.press(save);
    });
    expect(setSetting).not.toHaveBeenCalled();
  });

  it('surfaces the backend error when the voice is too long', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockRejectedValueOnce({
      response: { data: { detail: 'Persona is too long (2001 chars); max is 2000.' } },
    });
    const utils = renderScreen();
    const input = await utils.findByTestId('household-persona-input');
    await act(async () => {
      fireEvent.changeText(input, 'way too long');
    });
    await act(async () => {
      fireEvent.press(utils.getByTestId('household-save-persona'));
    });
    expect(alertSpy).toHaveBeenCalledWith('Error', 'Persona is too long (2001 chars); max is 2000.');
    alertSpy.mockRestore();
  });

  // AD6: the household's own Twilio account. The GET masks the SID and token;
  // the screen shows only whether they are set, and only an admin may edit.
  it('shows the TURN card to an admin on a server that has the setting, never the secret', async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
      'web_search.enabled': false, 'household.location': '', 'persona.household_prompt': '',
      'cameras.turn_url': 'turn:t.example.com:3478', 'cameras.turn_secret': '********',
      'cameras.turn_username': null, 'cameras.turn_credential': null,
    });
    const utils = renderScreen();
    expect((await utils.findByTestId('turn-status')).props.children).toMatch(/^Set up: turn:t.example.com:3478/);
    expect(utils.queryByText(/\*\*\*\*/)).toBeNull();
  });

  it('hides the TURN card on a server without the setting', async () => {
    const utils = renderScreen();
    await utils.findByTestId('twilio-edit');
    expect(utils.queryByTestId('turn-card')).toBeNull();
  });

  it('shows the household Twilio account as set without revealing secrets', async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
      'web_search.enabled': false,
      'household.location': '',
      'persona.household_prompt': '',
      'phone.twilio_account_sid': '********',
      'phone.twilio_auth_token': '********',
      'phone.twilio_from_number': '+15551234567',
    });
    const utils = renderScreen();
    await utils.findByTestId('twilio-edit');
    expect(utils.getByTestId('twilio-status').props.children).toBe(
      'Set up — calls are placed from +15551234567.',
    );
    expect(utils.queryByText(/\*\*\*\*/)).toBeNull();
  });

  it('admin sets up Twilio from the household screen → PUTs, then re-reads settings', async () => {
    const setSetting = setHouseholdSetting as jest.Mock;
    setSetting.mockClear();
    const getSettings = getHouseholdSettings as jest.Mock;
    const utils = renderScreen();
    fireEvent.press(await utils.findByTestId('twilio-edit'));
    const loadsBefore = getSettings.mock.calls.length;
    fireEvent.changeText(utils.getByTestId('twilio-sid-input'), 'AC123');
    fireEvent.changeText(utils.getByTestId('twilio-token-input'), 'tok');
    fireEvent.changeText(utils.getByTestId('twilio-from-input'), '+15551234567');
    await act(async () => {
      fireEvent.press(utils.getByTestId('twilio-save'));
    });
    expect(setSetting).toHaveBeenCalledWith('hh-1', 'phone.twilio_account_sid', 'AC123');
    expect(setSetting).toHaveBeenCalledWith('hh-1', 'phone.twilio_auth_token', 'tok');
    expect(setSetting).toHaveBeenCalledWith('hh-1', 'phone.twilio_from_number', '+15551234567');
    expect(getSettings.mock.calls.length).toBeGreaterThan(loadsBefore);
  });

  it('a plain member sees the Twilio status but cannot edit it', async () => {
    const utils = renderScreen([{ ...ME, role: 'member' }, BOB]);
    await membersLoaded();
    await utils.findByTestId('twilio-status');
    expect(utils.queryByTestId('twilio-edit')).toBeNull();
  });

  it('hides the time zone row against a server without household.timezone', async () => {
    const utils = renderScreen();
    await membersLoaded();
    await utils.findByTestId('twilio-card');
    expect(utils.queryByTestId('household-timezone-card')).toBeNull();
  });

  it('admin picks a time zone → PUT household.timezone, then re-reads settings', async () => {
    const getSettings = getHouseholdSettings as jest.Mock;
    getSettings.mockResolvedValueOnce({ 'web_search.enabled': false, 'household.timezone': '' });
    const utils = renderScreen();
    await membersLoaded();
    expect(await utils.findByText('Automatic — America/Chicago (from your nodes)')).toBeTruthy();
    const loadsBefore = getSettings.mock.calls.length;
    fireEvent.press(utils.getByTestId('household-timezone-row'));
    fireEvent.changeText(await utils.findByTestId('household-timezone-search'), 'berlin');
    await act(async () => {
      fireEvent.press(await utils.findByTestId('household-timezone-option-Europe/Berlin'));
    });
    expect(setHouseholdSetting).toHaveBeenCalledWith('hh-1', 'household.timezone', 'Europe/Berlin');
    await waitFor(() => expect(getSettings.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it('a plain member sees the time zone read-only', async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({ 'household.timezone': 'Asia/Tokyo' });
    const utils = renderScreen([{ ...ME, role: 'member' }, BOB]);
    await membersLoaded();
    expect(await utils.findByText('Asia/Tokyo')).toBeTruthy();
    expect(utils.queryByText('Change')).toBeNull();
  });
  it('hides the Pantry toggle against a server without pantry.enabled', async () => {
    const utils = renderScreen();
    await membersLoaded();
    await utils.findByTestId('household-web-search-toggle');
    expect(utils.queryByTestId('household-pantry-toggle')).toBeNull();
  });

  it('admin turns the Pantry on → PUT pantry.enabled', async () => {
    (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
      'web_search.enabled': false,
      'pantry.enabled': false,
    });
    const utils = renderScreen();
    const toggle = await utils.findByTestId('household-pantry-toggle');
    expect(toggle.props.value).toBe(false);

    await act(async () => {
      fireEvent(toggle, 'valueChange', true);
    });

    expect(setHouseholdSetting).toHaveBeenCalledWith('hh-1', 'pantry.enabled', true);
  });

  describe('watches & errand autonomy', () => {
    const WATCH_KEYS = { 'watches.enabled': false, 'errands.autonomous_enabled': false };

    it('hides both switches against a server without the keys', async () => {
      const utils = renderScreen();
      await membersLoaded();
      await utils.findByTestId('household-web-search-toggle');
      expect(utils.queryByTestId('household-watches-toggle')).toBeNull();
      expect(utils.queryByTestId('household-errands-autonomy-toggle')).toBeNull();
    });

    it('reflects the saved values', async () => {
      (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
        'watches.enabled': true,
        'errands.autonomous_enabled': false,
      });
      const utils = renderScreen();
      expect((await utils.findByTestId('household-watches-toggle')).props.value).toBe(true);
      expect(utils.getByTestId('household-errands-autonomy-toggle').props.value).toBe(false);
    });

    it.each([
      ['household-watches-toggle', 'watches.enabled'],
      ['household-errands-autonomy-toggle', 'errands.autonomous_enabled'],
    ])('admin turns %s on → PUT %s', async (testID, key) => {
      (getHouseholdSettings as jest.Mock).mockResolvedValueOnce(WATCH_KEYS);
      const utils = renderScreen();
      const toggle = await utils.findByTestId(testID);
      expect(toggle.props.value).toBe(false);

      await act(async () => {
        fireEvent(toggle, 'valueChange', true);
      });

      expect(setHouseholdSetting).toHaveBeenCalledWith('hh-1', key, true);
      expect(utils.getByTestId(testID).props.value).toBe(true);
    });

    it('a plain member sees both switches disabled, with the admin-only note', async () => {
      (getHouseholdSettings as jest.Mock).mockResolvedValueOnce({
        'watches.enabled': true,
        'errands.autonomous_enabled': false,
      });
      const utils = renderScreen([{ ...ME, role: 'member' }, BOB]);
      await membersLoaded();
      const watches = await utils.findByTestId('household-watches-toggle');
      const errands = utils.getByTestId('household-errands-autonomy-toggle');
      expect(watches.props.disabled).toBe(true);
      expect(errands.props.disabled).toBe(true);
      expect(watches.props.value).toBe(true);
      expect(utils.getByTestId('household-watches-admin-note')).toBeTruthy();
    });

    it.each([
      ['household-watches-toggle'],
      ['household-errands-autonomy-toggle'],
    ])('reverts %s and alerts when the write fails', async (testID) => {
      (getHouseholdSettings as jest.Mock).mockResolvedValueOnce(WATCH_KEYS);
      (setHouseholdSetting as jest.Mock).mockRejectedValueOnce({
        response: { status: 403, data: { detail: 'Household admin required' } },
      });
      const alertSpy = jest.spyOn(Alert, 'alert');
      const utils = renderScreen();
      const toggle = await utils.findByTestId(testID);

      await act(async () => {
        fireEvent(toggle, 'valueChange', true);
      });

      expect(alertSpy).toHaveBeenCalledWith('Error', 'Household admin required');
      expect(utils.getByTestId(testID).props.value).toBe(false);
      alertSpy.mockRestore();
    });
  });
});

// The Household tab opens the editor one section at a time (route param `section`).
describe('Household edit — one section per Household tab entry', () => {
  const renderSection = (section: string) => {
    get.mockImplementation((url: string) => {
      if (url.includes('/members')) return Promise.resolve({ data: [ME, BOB] });
      if (url.includes('/invites')) return Promise.resolve({ data: [INVITE] });
      return Promise.resolve({ data: [] });
    });
    const nav = makeNav();
    const utils = render(
      <PaperProvider theme={lightTheme}>
        <HouseholdEditScreen
          navigation={nav}
          route={{ params: { householdId: 'hh-1', householdName: 'Home', section }, key: 'k', name: 'HouseholdEdit' } as any}
        />
      </PaperProvider>,
    );
    return { ...utils, nav };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = { accessToken: 'tok', user: { id: 1, email: 'me@test.com' }, households: [{ id: 'hh-1' }, { id: 'hh-2' }] };
  });

  it('jarvis: personality and capabilities, not members or name', async () => {
    const utils = renderSection('jarvis');
    await utils.findByTestId('household-persona-input');
    expect(utils.getByText('Personality')).toBeTruthy();
    expect(utils.getByTestId('household-web-search-toggle')).toBeTruthy();
    expect(utils.queryByText('bob@test.com')).toBeNull();
    expect(utils.queryByTestId('household-name-input')).toBeNull();
  });

  it('knowledge: memory switches and the way into Memories', async () => {
    const utils = renderSection('knowledge');
    fireEvent.press(await utils.findByTestId('household-memories-row'));
    expect(utils.nav.navigate).toHaveBeenCalledWith('Memories');
    expect(utils.getByTestId('household-memory-toggle')).toBeTruthy();
    expect(utils.queryByTestId('household-persona-input')).toBeNull();
  });

  it('calls: the Twilio card and the way into Phonebook', async () => {
    const utils = renderSection('calls');
    fireEvent.press(await utils.findByTestId('household-phonebook-row'));
    expect(utils.nav.navigate).toHaveBeenCalledWith('Phonebook');
    expect(utils.queryByTestId('household-memory-toggle')).toBeNull();
  });

  it('home: name and location, not presence', async () => {
    const utils = renderSection('home');
    await utils.findByTestId('household-name-input');
    expect(utils.getByTestId('household-location-input')).toBeTruthy();
    expect(utils.queryByTestId('presence-enabled-toggle')).toBeNull();
  });
});
