import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import FacialRecognitionScreen, { SHOTS } from '../../src/screens/Household/FacialRecognitionScreen';
import { PaperWrapper } from '../testUtils';

// Facial recognition (jarvis-server docs/cc/faces.md): the first time on needs the D4 warning,
// members see no switches, a member's own face is three guided shots sent together.

let mockRole = 'admin';
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'h1', households: [{ id: 'h1', name: 'Home', role: mockRole }] } }),
}));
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
