import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import QrSignInScreen, { PROBLEMS } from '../../src/screens/Auth/QrSignInScreen';
import { lightTheme } from '../../src/theme';
import {
  clearPendingSignin,
  peekPendingSignin,
  setPendingSignin,
  takePendingSignin,
} from '../../src/utils/signinLink';

const SERVER = 'http://192.168.1.20:7700';
const OTHER = 'http://192.168.1.99:7700';
// A code the way jarvis-server mints it (32 random bytes, base64url).
const CODE = 'Q2hvb3NlIGEgY29kZSBsaWtlIHRoaXMgb25lXzEyMzQ';
const LINK = `jarvis://signin?server=${encodeURIComponent(SERVER)}&code=${CODE}`;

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
let mockHasStoredSession = false;
jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ loginWithCode: mockLoginWithCode, state: { hasStoredSession: mockHasStoredSession } }),
}));

// The link's server, asked for its service URLs before anything is redeemed there.
const mockFetchServiceUrls = jest.fn();
jest.mock('../../src/services/configDiscoveryService', () => ({
  fetchServiceUrls: (url: string) => mockFetchServiceUrls(url),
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

// Answer the "Sign in to Jarvis at <host>?" question with Sign in.
const signIn = async (findByTestId: (id: string) => Promise<unknown>) => {
  const button = await findByTestId('qr-signin-confirm-button');
  await act(async () => fireEvent.press(button as any));
};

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
    mockHasStoredSession = false;
    mockFetchServiceUrls.mockResolvedValue({ configServiceUrl: SERVER, authBaseUrl: 'http://192.168.1.20:7701' });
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

  it('asks before signing in on another server, and Cancel changes nothing', async () => {
    pointedAt(OTHER);
    const { findByTestId, getByTestId } = renderScreen();

    await act(async () => mockOnScan?.({ data: LINK }));

    expect(await findByTestId('qr-signin-confirm')).toHaveTextContent('Sign in to Jarvis at 192.168.1.20:7700?');
    fireEvent.press(getByTestId('qr-signin-cancel'));

    expect(mockGoBack).toHaveBeenCalled();
    expect(mockFetchServiceUrls).not.toHaveBeenCalled();
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(peekPendingSignin()).toBeNull();
  });

  it('asks the same way for a link the camera opened', async () => {
    pointedAt(OTHER);
    setPendingSignin({ server: 'https://Jarvis.Example.com/', code: CODE });

    expect(await renderScreen().findByTestId('qr-signin-confirm')).toHaveTextContent(
      'Sign in to Jarvis at jarvis.example.com?',
    );
    expect(mockLoginWithCode).not.toHaveBeenCalled();
  });

  it('on Sign in redeems the code on the new server first, and only then points the app there', async () => {
    mockLoginWithCode.mockResolvedValue(undefined);
    const { findByTestId } = renderScreen();

    await act(async () => mockOnScan?.({ data: LINK }));
    await signIn(findByTestId);

    await waitFor(() => expect(mockSetManualUrl).toHaveBeenCalledWith(SERVER));
    expect(mockFetchServiceUrls).toHaveBeenCalledWith(SERVER);
    expect(mockLoginWithCode).toHaveBeenCalledWith(CODE, {
      configServiceUrl: SERVER,
      authBaseUrl: 'http://192.168.1.20:7701',
    });
    expect(mockLoginWithCode).toHaveBeenCalledTimes(1);
    expect(mockLoginWithCode.mock.invocationCallOrder[0]).toBeLessThan(
      mockSetManualUrl.mock.invocationCallOrder[0],
    );
    expect(peekPendingSignin()).toBeNull();
  });

  it('leaves the phone on its old server when the code fails on the new one', async () => {
    pointedAt(OTHER);
    mockLoginWithCode.mockRejectedValue({ response: { status: 401 } });
    const { findByTestId } = renderScreen();

    await act(async () => mockOnScan?.({ data: LINK }));
    await signIn(findByTestId);

    expect(await screen.findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.otherJarvis);
    expect(mockSetManualUrl).not.toHaveBeenCalled();
  });

  it('says a code that was already used was used, not expired', () => {
    setPendingSignin({ server: SERVER, code: CODE });
    takePendingSignin();
    const { getByTestId } = renderScreen();

    act(() => mockOnScan?.({ data: LINK }));

    expect(getByTestId('qr-signin-scan-error')).toHaveTextContent(PROBLEMS.used);
    expect(mockLoginWithCode).not.toHaveBeenCalled();
  });

  it('leaves the phone on its old server when the new one does not answer', async () => {
    pointedAt(OTHER);
    mockFetchServiceUrls.mockResolvedValue(null);
    const { findByTestId } = renderScreen();

    await act(async () => mockOnScan?.({ data: LINK }));
    await signIn(findByTestId);

    expect(await screen.findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.unreachable);
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    expect(mockSetManualUrl).not.toHaveBeenCalled();
  });

  it('refuses a link while a session is stored (biometric unlock cancelled)', async () => {
    mockHasStoredSession = true;
    pointedAt(OTHER);
    setPendingSignin({ server: SERVER, code: CODE });

    expect(await renderScreen().findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.signedIn);
    expect(mockFetchServiceUrls).not.toHaveBeenCalled();
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    expect(mockSetManualUrl).not.toHaveBeenCalled();
  });

  it('redeems the code once on the server the app already uses', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockResolvedValue(undefined);
    setPendingSignin({ server: SERVER, code: CODE });

    const { getByTestId, queryByTestId } = renderScreen();

    expect(getByTestId('qr-signin-working')).toBeTruthy();
    await waitFor(() => expect(mockLoginWithCode).toHaveBeenCalledWith(CODE));
    // The phone's own server: no question, scanning at home stays one step.
    expect(queryByTestId('qr-signin-confirm')).toBeNull();
    expect(mockLoginWithCode).toHaveBeenCalledTimes(1);
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(peekPendingSignin()).toBeNull();
    // The same link again (a cold start's initial URL after a remount) is ignored.
    expect(setPendingSignin({ server: SERVER, code: CODE })).toBe(false);
  });

  it('turns an expired code into a sentence and a Scan again button, never the raw error', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockRejectedValue({
      response: { status: 401, data: { detail: 'Invalid or expired sign-in code' } },
    });
    setPendingSignin({ server: SERVER, code: CODE });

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
    setPendingSignin({ server: SERVER, code: CODE });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.unreachable);
  });

  it('does not try to sign in when the server the app uses is unreachable', async () => {
    mockManualUrl = SERVER;
    mockConfig = { configServiceUrl: SERVER, authBaseUrl: '' };
    mockFallbackMessage = `Can't reach the server at ${SERVER}.`;
    setPendingSignin({ server: SERVER, code: CODE });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.unreachable);
    expect(mockLoginWithCode).not.toHaveBeenCalled();
    expect(mockSetManualUrl).not.toHaveBeenCalled();
  });

  it('says another server error plainly', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockRejectedValue({ response: { status: 500, data: { detail: 'boom' } } });
    setPendingSignin({ server: SERVER, code: CODE });

    const { findByTestId, queryByText } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(PROBLEMS.failed);
    expect(queryByText(/boom/)).toBeNull();
  });

  it('redeems a link with no server on the server the app already uses', async () => {
    pointedAt(SERVER);
    mockLoginWithCode.mockResolvedValue(undefined);
    renderScreen();

    await act(async () => mockOnScan?.({ data: `jarvis://signin?code=${CODE}` }));

    await waitFor(() => expect(mockLoginWithCode).toHaveBeenCalledWith(CODE));
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(peekPendingSignin()).toBeNull();
  });

  it('asks for the home Wi-Fi when a link has no server and the app knows none', async () => {
    setPendingSignin({ server: null, code: CODE });

    const { findByTestId } = renderScreen();

    expect(await findByTestId('qr-signin-problem')).toHaveTextContent(
      'Open Jarvis on your home Wi-Fi and scan again, or enter your server under Advanced.',
    );
    expect(mockSetManualUrl).not.toHaveBeenCalled();
    expect(mockLoginWithCode).not.toHaveBeenCalled();
  });
});
