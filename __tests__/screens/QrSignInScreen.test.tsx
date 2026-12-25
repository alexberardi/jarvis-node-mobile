import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import QrSignInScreen, { PROBLEMS } from '../../src/screens/Auth/QrSignInScreen';
import { lightTheme } from '../../src/theme';
import {
  clearPendingSignin,
  peekPendingSignin,
  setPendingSignin,
} from '../../src/utils/signinLink';

const SERVER = 'http://192.168.1.20:7700';
const LINK = `jarvis://signin?server=${encodeURIComponent(SERVER)}&code=CODE1234`;

// The scanner: tests fire a scan through the props the screen hands the camera.
let mockOnScan: ((e: { data: string }) => void) | undefined;
let mockPermission: { granted: boolean } | null = { granted: true };
const mockRequestPermission = jest.fn();
jest.mock('expo-camera', () => {
  const { View } = require('react-native');
  return {
    CameraView: (props: { onBarcodeScanned?: (e: { data: string }) => void; testID?: string }) => {
      mockOnScan = props.onBarcodeScanned;
      return <View testID={props.testID} />;
    },
    useCameraPermissions: () => [mockPermission, mockRequestPermission],
  };
});

const mockLoginWithCode = jest.fn();
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ loginWithCode: mockLoginWithCode }),
}));

let mockManualUrl: string | null = null;
let mockConfig = { configServiceUrl: null as string | null, authBaseUrl: '' };
let mockFallbackMessage: string | null = null;
const mockSetManualUrl = jest.fn().mockResolvedValue(undefined);
jest.mock('../../src/contexts/ConfigContext', () => ({
  useConfig: () => ({
    config: mockConfig,
    manualUrl: mockManualUrl,
    fallbackMessage: mockFallbackMessage,
    setManualUrl: mockSetManualUrl,
  }),
}));

const mockGoBack = jest.fn();
const navigation = { goBack: mockGoBack, navigate: jest.fn() } as any;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);
const renderScreen = () => render(<QrSignInScreen navigation={navigation} route={{} as any} />, { wrapper });

const pointedAt = (server: string | null) => {
  mockManualUrl = server;
  mockConfig = { configServiceUrl: server, authBaseUrl: server ? 'http://192.168.1.20:7701' : '' };
};

describe('QrSignInScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearPendingSignin();
    mockPermission = { granted: true };
    mockFallbackMessage = null;
    mockOnScan = undefined;
    pointedAt(null);
  });

  it('shows the scanner with one sentence saying what to scan', () => {
    const { getByTestId, getByText } = renderScreen();

    expect(getByTestId('qr-signin-camera')).toBeTruthy();
    expect(getByText('Open Jarvis on your computer and point this phone at the sign-in code.')).toBeTruthy();
  });

  it('asks for the camera in a sentence and a button', () => {
    mockPermission = { granted: false };
    const { getByTestId, getByText } = renderScreen();

    expect(getByText('Jarvis needs the camera to scan the code on your computer.')).toBeTruthy();
    fireEvent.press(getByTestId('qr-signin-allow-camera'));
    expect(mockRequestPermission).toHaveBeenCalled();
  });

  it('says so when the scanned code is not a sign-in code', () => {
    const { getByTestId } = renderScreen();

    act(() => mockOnScan?.({ data: 'https://example.com' }));

    expect(getByTestId('qr-signin-scan-error')).toHaveTextContent(/isn't a Jarvis sign-in code/);
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(mockLoginWithCode).not.toHaveBeenCalled();
  });

  it('points the app at a new server first (the app remounts and comes back here)', async () => {
    renderScreen();

    await act(async () => mockOnScan?.({ data: LINK }));

    expect(mockSetManualUrl).toHaveBeenCalledWith(SERVER);
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    // The link waits for the remounted app, marked so it isn't pointed twice.
    expect(peekPendingSignin()).toEqual({ server: SERVER, code: 'CODE1234', pointed: true });
  });

  it('redeems the code once on the server the app already uses', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockResolvedValue(undefined);
    setPendingSignin({ server: SERVER, code: 'CODE1234' });

    const { getByTestId } = renderScreen();

    expect(getByTestId('qr-signin-working')).toBeTruthy();
    await waitFor(() => expect(mockLoginWithCode).toHaveBeenCalledWith('CODE1234'));
    expect(mockLoginWithCode).toHaveBeenCalledTimes(1);
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(peekPendingSignin()).toBeNull();
    // The same link again (a cold start's initial URL after a remount) is ignored.
    expect(setPendingSignin({ server: SERVER, code: 'CODE1234' })).toBe(false);
  });

  it('turns an expired code into a sentence and a Scan again button, never the raw error', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockRejectedValue({
      response: { status: 401, data: { detail: 'Invalid or expired sign-in code' } },
    });
    setPendingSignin({ server: SERVER, code: 'OLD' });

    const { findByTestId, getByTestId, queryByText } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(
      'This code has expired. Show a new one on your computer and scan again.',
    );
    expect(queryByText(/Invalid or expired/)).toBeNull();

    fireEvent.press(getByTestId('qr-signin-scan-again'));
    expect(getByTestId('qr-signin-camera')).toBeTruthy();
  });

  it('says the phone cannot reach Jarvis when the server did not answer', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockRejectedValue(new Error('Network Error'));
    setPendingSignin({ server: SERVER, code: 'C' });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.unreachable);
  });

  it('does not try to sign in when the server it was pointed at is unreachable', async () => {
    // Back after the remount: the address is set but discovery failed.
    mockManualUrl = SERVER;
    mockConfig = { configServiceUrl: SERVER, authBaseUrl: '' };
    mockFallbackMessage = `Can't reach the server at ${SERVER}.`;
    setPendingSignin({ server: SERVER, code: 'C' });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.unreachable);
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    expect(mockSetManualUrl).not.toHaveBeenCalled();
  });

  it('says another server error plainly', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockRejectedValue({ response: { status: 500, data: { detail: 'boom' } } });
    setPendingSignin({ server: SERVER, code: 'C' });

    const { findByTestId, queryByText } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.failed);
    expect(queryByText(/boom/)).toBeNull();
  });

  it('redeems a link with no server on the server the app already uses', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockResolvedValue(undefined);
    renderScreen();

    await act(async () => mockOnScan?.({ data: 'jarvis://signin?code=CODE1234' }));

    await waitFor(() => expect(mockLoginWithCode).toHaveBeenCalledWith('CODE1234'));
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(peekPendingSignin()).toBeNull();
  });

  it('asks for the home Wi-Fi when a link has no server and the app knows none', async () => {
    setPendingSignin({ server: null, code: 'CODE1234' });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(
      'Open Jarvis on your home Wi-Fi and scan again, or enter your server under Advanced.',
    );
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(mockLoginWithCode).not.toHaveBeenCalled();
  });
});
