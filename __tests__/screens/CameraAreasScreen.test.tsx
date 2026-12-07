import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import CameraAreasScreen from '../../src/screens/Devices/CameraAreasScreen';
import { lightTheme } from '../../src/theme';

const mockApi = { getPorch: jest.fn(), putPorch: jest.fn() };
jest.mock('../../src/api/facesApi', () => ({
  getPorch: (...a: unknown[]) => mockApi.getPorch(...a),
  putPorch: (...a: unknown[]) => mockApi.putPorch(...a),
}));
jest.mock('../../src/services/cameraWebRTC', () => ({
  openCameraSession: jest.fn(() => Promise.reject(new Error('no camera'))),
  events: (pc: unknown) => pc,
}));
jest.mock('react-native-webrtc', () => {
  const { View } = require('react-native');
  return { RTCView: (p: object) => <View {...p} /> };
});
let mockRole = 'admin';
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { households: [{ id: 'h1', role: mockRole }] } }),
}));

const PORCH = { id: 'porch', kind: 'porch', points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] };
const route = { params: { deviceId: 'c1', householdId: 'h1', deviceName: 'Doorbell' } };

async function renderScreen() {
  render(
    <PaperProvider theme={lightTheme}>
      <CameraAreasScreen navigation={{ goBack: jest.fn() } as never} route={route as never} />
    </PaperProvider>,
  );
  await act(async () => {});
  fireEvent(screen.getByTestId('areas-picture'), 'layout', { nativeEvent: { layout: { width: 400, height: 300 } } });
}

const tap = (x: number, y: number) =>
  fireEvent(screen.getByTestId('areas-picture'), 'responderGrant', { nativeEvent: { locationX: x, locationY: y } });

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'admin';
  mockApi.getPorch.mockResolvedValue({ enabled: true, areas: [PORCH], faces: true });
  mockApi.putPorch.mockImplementation(async (_h: string, _d: string, c: object) => c);
});

it('draws a bin area and saves the whole document with faces unchanged', async () => {
  await renderScreen();
  expect(screen.getByTestId('areas-placeholder')).toBeTruthy();
  fireEvent.press(screen.getByTestId('areas-add'));
  fireEvent.press(screen.getByTestId('areas-kind-bin'));
  tap(300, 200);
  tap(380, 200);
  expect(screen.getByTestId('areas-done')).toBeDisabled();
  tap(380, 280);
  fireEvent.press(screen.getByTestId('areas-done'));
  await act(async () => { fireEvent.press(screen.getByText('Save areas')); });

  expect(mockApi.putPorch).toHaveBeenCalledWith('h1', 'c1', {
    enabled: true,
    faces: true,
    areas: [PORCH, { id: 'bin', kind: 'bin', points: [[0.75, 0.6667], [0.95, 0.6667], [0.95, 0.9333]] }],
  });
  expect(screen.queryByText('Save areas')).toBeNull();
});

it('drags and deletes corners, and holds back an area with too few', async () => {
  await renderScreen();
  fireEvent.press(screen.getByTestId('areas-item-porch'));
  tap(42, 32); // corner 0 at (40, 30)
  fireEvent(screen.getByTestId('areas-picture'), 'responderMove', { nativeEvent: { locationX: 0, locationY: 0 } });
  fireEvent(screen.getByTestId('areas-picture'), 'responderRelease');
  await act(async () => { fireEvent.press(screen.getByText('Save areas')); });
  expect(mockApi.putPorch.mock.calls[0][2].areas[0].points).toEqual([[0, 0], [0.5, 0.1], [0.5, 0.5]]);
  fireEvent.press(screen.getByTestId('areas-delete-point'));
  expect(screen.getByText('Porch needs at least 3 corners.')).toBeTruthy();
  expect(screen.queryByText('Save areas')).toBeNull();
});

it('deletes an area', async () => {
  await renderScreen();
  fireEvent.press(screen.getByTestId('areas-delete-porch'));
  await act(async () => { fireEvent.press(screen.getByText('Save areas')); });
  expect(mockApi.putPorch).toHaveBeenCalledWith('h1', 'c1', { enabled: true, faces: true, areas: [] });
});

it('says why the server refused', async () => {
  mockApi.putPorch.mockRejectedValue({ response: { data: { detail: 'Invalid areas: area 1: kind must be one of …' } } });
  await renderScreen();
  fireEvent.press(screen.getByTestId('areas-delete-porch'));
  await act(async () => { fireEvent.press(screen.getByText('Save areas')); });
  expect(screen.getByText(/Invalid areas/)).toBeTruthy();
});

it('shows a member the areas without editing', async () => {
  mockRole = 'member';
  await renderScreen();
  expect(screen.getByText('Porch')).toBeTruthy();
  expect(screen.queryByTestId('areas-add')).toBeNull();
  expect(screen.queryByTestId('areas-delete-porch')).toBeNull();
  expect(screen.queryByTestId('areas-save')).toBeNull();
});
