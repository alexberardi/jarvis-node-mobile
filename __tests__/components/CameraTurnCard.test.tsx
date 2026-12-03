import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

import CameraTurnCard, { turnStateFromSettings, type TurnState } from '../../src/components/CameraTurnCard';
import { setHouseholdSetting } from '../../src/api/householdSettingsApi';
import { PaperWrapper } from '../testUtils';

// The household's TURN server for cameras away from home (jarvis-server camera-webrtc W8): the
// secrets are write-only, a blank secret keeps the saved one, and Remove clears every key.

jest.mock('../../src/api/householdSettingsApi', () => {
  const actual = jest.requireActual('../../src/api/householdSettingsApi');
  return { ...actual, setHouseholdSetting: jest.fn(() => Promise.resolve()) };
});
const setSetting = setHouseholdSetting as jest.Mock;

const NONE: TurnState = { url: '', secretSet: false, username: '', passwordSet: false };
const renderCard = (state: TurnState) => {
  const onChanged = jest.fn(() => Promise.resolve());
  const utils = render(
    <PaperWrapper>
      <CameraTurnCard householdId="hh-1" state={state} loading={false} onChanged={onChanged} />
    </PaperWrapper>,
  );
  return { ...utils, onChanged };
};

beforeEach(() => jest.clearAllMocks());

it('reads whether the secrets are set, never their values', () => {
  expect(turnStateFromSettings({
    'cameras.turn_url': 'turn:t.example.com:3478', 'cameras.turn_secret': '********',
    'cameras.turn_username': null, 'cameras.turn_credential': null,
  })).toEqual({ url: 'turn:t.example.com:3478', secretSet: true, username: '', passwordSet: false });
  expect(turnStateFromSettings({})).toEqual(NONE);
});

it('sets up a TURN server with a shared secret, URL first', async () => {
  const { getByTestId, onChanged } = renderCard(NONE);
  expect(getByTestId('turn-status').props.children).toBe('Not set up.');
  fireEvent.press(getByTestId('turn-edit'));
  fireEvent.changeText(getByTestId('turn-url-input'), ' turn:t.example.com:3478 ');
  fireEvent.changeText(getByTestId('turn-secret-input'), 's3cret');
  await act(async () => { fireEvent.press(getByTestId('turn-save')); });
  expect(setSetting.mock.calls).toEqual([
    ['hh-1', 'cameras.turn_url', 'turn:t.example.com:3478'],
    ['hh-1', 'cameras.turn_secret', 's3cret'],
  ]);
  expect(onChanged).toHaveBeenCalled();
});

it("keeps a saved secret when left blank, and shows the server's reason for a bad URL", async () => {
  setSetting.mockRejectedValueOnce({ response: { data: { detail: 'expected a turn: or turns: URL' } } });
  const { getByTestId } = renderCard({ url: 'turn:t.example.com:3478', secretSet: true, username: '', passwordSet: false });
  expect(getByTestId('turn-status').props.children).toMatch(/own login/);
  fireEvent.press(getByTestId('turn-edit'));
  fireEvent.changeText(getByTestId('turn-url-input'), 'https://t.example.com');
  await act(async () => { fireEvent.press(getByTestId('turn-save')); });
  expect(setSetting.mock.calls).toEqual([['hh-1', 'cameras.turn_url', 'https://t.example.com']]);
  expect(getByTestId('turn-error').props.children).toBe('expected a turn: or turns: URL');
});

it('removes every TURN key after confirming', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const { getByTestId } = renderCard({ url: 'turn:t.example.com:3478', secretSet: true, username: 'u', passwordSet: true });
  fireEvent.press(getByTestId('turn-remove'));
  const remove = (alert.mock.calls[0][2] as { text: string; onPress?: () => void }[]).find((b) => b.text === 'Remove');
  await act(async () => { remove?.onPress?.(); });
  expect(setSetting.mock.calls.map((c) => [c[1], c[2]])).toEqual([
    ['cameras.turn_url', ''], ['cameras.turn_secret', ''], ['cameras.turn_username', ''], ['cameras.turn_credential', ''],
  ]);
});
