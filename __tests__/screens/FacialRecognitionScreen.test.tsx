import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';
import { Dialog } from 'react-native-paper';

import FacialRecognitionScreen, { SHOTS } from '../../src/screens/Household/FacialRecognitionScreen';
import { PaperWrapper } from '../testUtils';

// Facial recognition (jarvis-server docs/cc/faces.md): the first time on needs the D4 warning,
// members see no switches, a member's own face is three guided shots sent together.

let mockRole = 'admin';
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'h1', accessToken: 'tok', households: [{ id: 'h1', name: 'Home', role: mockRole }] } }),
}));
const mockListMembers = jest.fn();
jest.mock('../../src/api/householdApi', () => ({ listHouseholdMembers: (...a: unknown[]) => mockListMembers(...a) }));
jest.mock('../../src/api/apiClient', () => ({ __esModule: true, default: {}, getCurrentAccessToken: () => 'tok' }));
jest.mock('expo-image-picker', () => ({
  CameraType: { front: 'front', back: 'back' },
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true, assets: null }),
}));

const mockApi = {
  getFaces: jest.fn(),
  putFaces: jest.fn(),
  listStrangers: jest.fn(),
  enrolMe: jest.fn(),
  claimStranger: jest.fn(),
  removeAddedFaces: jest.fn(),
};
jest.mock('../../src/api/facesApi', () => {
  const actual = jest.requireActual('../../src/api/facesApi');
  return {
    ...actual,
    getFaces: (...a: unknown[]) => mockApi.getFaces(...a),
    putFaces: (...a: unknown[]) => mockApi.putFaces(...a),
    listStrangers: (...a: unknown[]) => mockApi.listStrangers(...a),
    enrolMe: (...a: unknown[]) => mockApi.enrolMe(...a),
    claimStranger: (...a: unknown[]) => mockApi.claimStranger(...a),
    removeAddedFaces: (...a: unknown[]) => mockApi.removeAddedFaces(...a),
  };
});

const OFF = { enabled: false, strangers: true, unreviewed_days: 30, accepted: null, models_installed: true, guests: [], my_faces: 0 };
const ON = { ...OFF, enabled: true, accepted: { by: 1, at: '2026-12-06T10:00:00Z', region: 'New Jersey, US' } };

const renderScreen = () => render(<PaperWrapper><FacialRecognitionScreen /></PaperWrapper>);

// Loading resolves in a promise; flush it inside act before reading the screen.
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'admin';
  mockApi.getFaces.mockResolvedValue(OFF);
  mockApi.listStrangers.mockResolvedValue([]);
  mockApi.putFaces.mockImplementation(async (_h: string, u: object) => ({ ...ON, ...u }));
});

it('an admin turning it on the first time must give a region and accept the warning', async () => {
  const { getByTestId } = renderScreen();
  await flush();
  await act(async () => { fireEvent(getByTestId('faces-enabled'), 'valueChange', true); });
  expect(mockApi.putFaces).not.toHaveBeenCalled();
  expect(getByTestId('faces-turn-on')).toBeDisabled();
  fireEvent.changeText(getByTestId('faces-region'), ' New Jersey, US ');
  expect(getByTestId('faces-turn-on')).toBeDisabled();
  fireEvent.press(getByTestId('faces-accept'));
  await act(async () => { fireEvent.press(getByTestId('faces-turn-on')); });
  expect(mockApi.putFaces).toHaveBeenCalledWith('h1', { enabled: true, strangers: true, unreviewed_days: 30, accept_warning: true, region: 'New Jersey, US' });
});

it('once accepted, the switch saves straight away', async () => {
  mockApi.getFaces.mockResolvedValue({ ...ON, enabled: false });
  const { getByTestId, queryByTestId } = renderScreen();
  await flush();
  await act(async () => { fireEvent(getByTestId('faces-enabled'), 'valueChange', true); });
  expect(mockApi.putFaces).toHaveBeenCalledWith('h1', { enabled: true, strangers: true, unreviewed_days: 30 });
  expect(queryByTestId('faces-turn-on')).toBeNull();
});

it('a member sees the state but no switches, and can say that’s me', async () => {
  mockRole = 'member';
  mockApi.getFaces.mockResolvedValue(ON);
  mockApi.listStrangers.mockResolvedValue([{ id: 'g1', faces: 2, visits: 2, first_seen: '2026-12-05T10:00:00Z', last_seen: '2026-12-06T10:00:00Z', face_id: 7 }]);
  mockApi.claimStranger.mockResolvedValue(undefined);
  const { getByTestId, queryByTestId, getByText, queryByText } = renderScreen();
  await flush();
  expect(getByTestId('faces-status').props.children).toBe('On for this household.');
  expect(queryByTestId('faces-enabled')).toBeNull();
  expect(queryByTestId('faces-add-guest')).toBeNull();
  expect(queryByText('Save as guest')).toBeNull();
  expect(queryByText('This is…')).toBeNull();
  await act(async () => { fireEvent.press(getByText('That’s me')); });
  expect(mockApi.claimStranger).toHaveBeenCalledWith('h1', 'g1');
});

it('a member’s own face is three guided front-camera shots, sent together, with each problem shown', async () => {
  mockRole = 'member';
  mockApi.getFaces.mockResolvedValue(ON);
  mockApi.enrolMe.mockResolvedValue({ added: 2, problems: { '3': 'turned away' } });
  (ImagePicker.launchCameraAsync as jest.Mock)
    .mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///1.jpg' }] })
    .mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///2.jpg' }] })
    .mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///3.jpg' }] });
  const { getByTestId } = renderScreen();
  await flush();
  fireEvent.press(getByTestId('faces-me-start'));
  for (let i = 0; i < SHOTS.length; i++) {
    expect(getByTestId('faces-shot-step').props.children.join('')).toBe(`Photo ${i + 1} of 3: ${SHOTS[i]}`);
    await act(async () => { fireEvent.press(getByTestId('faces-shot-take')); });
  }
  expect((ImagePicker.launchCameraAsync as jest.Mock).mock.calls[0][0]).toMatchObject({ cameraType: 'front' });
  expect(mockApi.enrolMe).toHaveBeenCalledWith('h1', ['file:///1.jpg', 'file:///2.jpg', 'file:///3.jpg']);
  await waitFor(() => expect(getByTestId('faces-problems')).toHaveTextContent(/Photo 3: Turned too far: face the camera a bit more/));
});

const STRANGER = { id: 'g1', faces: 2, visits: 2, first_seen: '2026-12-05T10:00:00Z', last_seen: '2026-12-06T10:00:00Z', face_id: 7 };

it('an admin saves a stranger to a member with "This is…"', async () => {
  mockApi.getFaces.mockResolvedValue(ON);
  mockApi.listStrangers.mockResolvedValue([STRANGER]);
  mockApi.claimStranger.mockResolvedValue(undefined);
  mockListMembers.mockResolvedValue([
    { user_id: 1, username: 'alex', display_name: 'Alex', email: 'a@x.test', role: 'admin' },
    { user_id: 11, username: 'sam', display_name: null, email: 's@x.test', role: 'member' },
  ]);
  const { getByTestId, getByText, UNSAFE_getAllByType } = renderScreen();
  await flush();
  // The member picker, by its visible prop: Paper animates a closing dialog out over real time.
  const picker = () => UNSAFE_getAllByType(Dialog).find((d) => d.props.testID === 'faces-member-dialog')!;
  expect(picker().props.visible).toBe(false);
  await act(async () => { fireEvent.press(getByText('This is…')); });
  expect(picker().props.visible).toBe(true);
  expect(mockListMembers).toHaveBeenCalledWith('h1', 'tok');
  expect(getByTestId('faces-member-save')).toBeDisabled();
  fireEvent.press(getByText('sam'));
  await act(async () => { fireEvent.press(getByTestId('faces-member-save')); });
  expect(mockApi.claimStranger).toHaveBeenCalledWith('h1', 'g1', 11);
  expect(picker().props.visible).toBe(false);
});

it('"This is…" shows the server’s error and keeps the picker open', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockApi.getFaces.mockResolvedValue(ON);
  mockApi.listStrangers.mockResolvedValue([STRANGER]);
  mockApi.claimStranger.mockRejectedValue({ response: { status: 404, data: { detail: 'Member not found' } } });
  mockListMembers.mockResolvedValue([{ user_id: 11, username: 'sam', email: 's@x.test', role: 'member' }]);
  const { getByTestId, getByText } = renderScreen();
  await flush();
  await act(async () => { fireEvent.press(getByText('This is…')); });
  fireEvent.press(getByText('sam'));
  await act(async () => { fireEvent.press(getByTestId('faces-member-save')); });
  expect(alert).toHaveBeenCalledWith('Facial recognition', 'Member not found');
  expect(getByTestId('faces-member-dialog')).toBeTruthy();
});

it('a member sees faces others added to them and can remove one', async () => {
  mockRole = 'member';
  const alert = jest.spyOn(Alert, 'alert');
  mockApi.getFaces.mockResolvedValue({ ...ON, my_faces: 4, added_faces: [{ id: 'g9', by: 1, by_name: 'Carl', at: '2026-12-07T15:00:00Z', faces: 2 }] });
  mockApi.removeAddedFaces.mockResolvedValue(undefined);
  const { getByTestId, getByText } = renderScreen();
  await flush();
  expect(getByTestId('faces-added-g9')).toHaveTextContent(/Added from the door by Carl, Dec 7\. Not you\? Remove it\./);
  fireEvent.press(getByText('Remove'));
  const buttons = alert.mock.calls.at(-1)![2]!;
  await act(async () => { buttons.find((b) => b.text === 'Remove')!.onPress!(); });
  expect(mockApi.removeAddedFaces).toHaveBeenCalledWith('h1', 'g9');
});
