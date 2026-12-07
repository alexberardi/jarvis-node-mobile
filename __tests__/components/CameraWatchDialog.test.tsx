import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import CameraWatchDialog from '../../src/components/CameraWatchDialog';
import { PaperWrapper } from '../testUtils';

// A camera's porch feed and "Recognise faces": the areas go back as read, and faces stays off
// while the household has facial recognition off.

const mockApi = { getPorch: jest.fn(), putPorch: jest.fn(), getFaces: jest.fn() };
jest.mock('../../src/api/facesApi', () => ({
  getPorch: (...a: unknown[]) => mockApi.getPorch(...a),
  putPorch: (...a: unknown[]) => mockApi.putPorch(...a),
  getFaces: (...a: unknown[]) => mockApi.getFaces(...a),
}));

const AREAS = [{ id: 'path', points: [[0, 0], [1, 0], [1, 1]] }];
const renderDialog = () =>
  render(<PaperWrapper><CameraWatchDialog visible householdId="h1" deviceId="cam1" onDismiss={jest.fn()} /></PaperWrapper>);

// Loading resolves in a promise; flush it inside act before reading the screen.
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  jest.clearAllMocks();
  mockApi.getPorch.mockResolvedValue({ enabled: true, areas: AREAS, faces: false });
  mockApi.putPorch.mockImplementation(async (_h: string, _d: string, c: object) => c);
});

it('turns faces on and sends the areas back unchanged', async () => {
  mockApi.getFaces.mockResolvedValue({ enabled: true });
  const { getByTestId } = renderDialog();
  await flush();
  expect(getByTestId('camera-watch-faces').props.disabled).toBe(false);
  await act(async () => { fireEvent(getByTestId('camera-watch-faces'), 'valueChange', true); });
  expect(mockApi.putPorch).toHaveBeenCalledWith('h1', 'cam1', { enabled: true, areas: AREAS, faces: true });
});

it('faces can’t be turned on while the household has it off', async () => {
  mockApi.getFaces.mockResolvedValue({ enabled: false });
  const { getByTestId, getByText } = renderDialog();
  await flush();
  expect(getByTestId('camera-watch-faces').props.disabled).toBe(true);
  expect(getByText(/Turn on facial recognition for the household first/)).toBeTruthy();
});
