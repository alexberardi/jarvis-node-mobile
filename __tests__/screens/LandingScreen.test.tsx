import React from 'react';
import { act, render, fireEvent } from '@testing-library/react-native';
import { Alert, KeyboardAvoidingView, ScrollView } from 'react-native';
import { PaperProvider } from 'react-native-paper';

import LandingScreen from '../../src/screens/Auth/LandingScreen';
import { lightTheme } from '../../src/theme';
import { clearPendingSignin, setPendingSignin } from '../../src/utils/signinLink';

const mockNavigate = jest.fn();

const mockNavigation = {
  navigate: mockNavigate,
} as any;

const mockToggleTheme = jest.fn();

jest.spyOn(Alert, 'alert');

// Set when the app signed the user out on its own (e.g. a password reset).
let mockSignOutNotice: string | null = null;

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    get state() {
      return { signOutNotice: mockSignOutNotice };
    },
  }),
}));

// The server URL state, set per test. Most tests run with a URL set, so the
// Log In and Create Account buttons navigate.
const SERVER = 'http://192.168.1.100:7700';
let mockManualUrl: string | null = SERVER;
let mockConfigServiceUrl: string | null = SERVER;
let mockFallbackMessage: string | null = null;
const mockSetManualUrl = jest.fn().mockResolvedValue(undefined);

jest.mock('../../src/contexts/ConfigContext', () => ({
  useConfig: () => ({
    fallbackMessage: mockFallbackMessage,
    config: { configServiceUrl: mockConfigServiceUrl },
    manualUrl: mockManualUrl,
    setManualUrl: mockSetManualUrl,
    rediscover: jest.fn(),
  }),
}));

jest.mock('../../src/theme/ThemeProvider', () => ({
  useThemePreference: () => ({
    isDark: false,
    toggleTheme: mockToggleTheme,
  }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

describe('LandingScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSignOutNotice = null;
    mockManualUrl = SERVER;
    mockConfigServiceUrl = SERVER;
    mockFallbackMessage = null;
    clearPendingSignin();
  });

  it('stays on Landing after an ordinary sign-out', () => {
    render(<LandingScreen navigation={mockNavigation} route={{} as any} />, { wrapper });

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('goes straight to Login (once) after an app-initiated sign-out', () => {
    mockSignOutNotice = 'Your password was reset. Sign in to set a new one.';

    const { rerender } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper },
    );
    rerender(<LandingScreen navigation={mockNavigation} route={{} as any} />);

    // Once per notice, so backing out of Login to Landing isn't bounced again.
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('Login');
  });


  it('gives Sign in with email the testID the Maestro login subflow taps', () => {
    const { getByTestId } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    expect(getByTestId('landing-login-button')).toHaveTextContent('Sign in with email');
    fireEvent.press(getByTestId('landing-login-button'));

    expect(mockNavigate).toHaveBeenCalledWith('Login');
  });

  it('says what the screen is for in one sentence', () => {
    const { getByText } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    expect(getByText('Jarvis')).toBeTruthy();
    expect(getByText("Connect this phone to your home's Jarvis.")).toBeTruthy();
  });

  it('opens the scanner from Scan the code, even with no server set', () => {
    mockManualUrl = null;
    mockConfigServiceUrl = null;
    const { getByText } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    fireEvent.press(getByText('Scan the code'));

    expect(mockNavigate).toHaveBeenCalledWith('QrSignIn');
  });

  it('opens the join screen from I have an invite', () => {
    const { getByTestId } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    expect(getByTestId('landing-register-button')).toHaveTextContent('I have an invite');
    fireEvent.press(getByTestId('landing-register-button'));

    expect(mockNavigate).toHaveBeenCalledWith('Register');
  });

  it('carries on with a sign-in link that is waiting', () => {
    setPendingSignin({ server: SERVER, code: 'abc' });
    render(<LandingScreen navigation={mockNavigation} route={{} as any} />, { wrapper });

    expect(mockNavigate).toHaveBeenCalledWith('QrSignIn');
  });

  it('should render theme toggle button', () => {
    const { getByLabelText } = render(
      <LandingScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const toggle = getByLabelText('Toggle dark mode');
    expect(toggle).toBeTruthy();

    fireEvent.press(toggle);
    expect(mockToggleTheme).toHaveBeenCalled();
  });

  describe('server address (Advanced)', () => {
    const renderLanding = () =>
      render(<LandingScreen navigation={mockNavigation} route={{} as any} />, { wrapper });

    it('is folded away by default: no address shown or typed outside Advanced', () => {
      mockManualUrl = null;
      const { getByText, queryByTestId, queryByText } = renderLanding();

      expect(getByText('Advanced')).toBeTruthy();
      expect(queryByTestId('server-url-input')).toBeNull();
      expect(queryByText(SERVER)).toBeNull();
      expect(queryByText(/Config Service URL/i)).toBeNull();
    });

    it('keeps the address field above the keyboard: the screen sits in a padding KeyboardAvoidingView', () => {
      const { UNSAFE_getByType } = renderLanding();
      const kav = UNSAFE_getByType(KeyboardAvoidingView);

      // padding on both platforms; iOS's default in KeyboardSafeView is none
      expect(kav.props.behavior).toBe('padding');
      expect(kav.findByType(ScrollView).props.keyboardShouldPersistTaps).toBe('handled');
    });

    it('opens by default when an address was set by hand', () => {
      const { getByTestId } = renderLanding();

      expect(getByTestId('server-url-input')).toBeTruthy();
    });

    it.each(['Sign in with email', 'I have an invite'])(
      'blocks %s with a sentence and opens Advanced when no server is set',
      (label) => {
        mockManualUrl = null;
        mockConfigServiceUrl = null;
        const { getByText, queryByTestId, getByTestId } = renderLanding();

        expect(queryByTestId('landing-needs-server')).toBeNull();
        fireEvent.press(getByText(label));

        expect(mockNavigate).not.toHaveBeenCalled();
        expect(getByTestId('landing-needs-server')).toHaveTextContent(
          'Scan the code on your computer first, or enter your server under Advanced.',
        );
        expect(getByTestId('server-url-input')).toBeTruthy();
      },
    );

    it('is pre-filled with the shown address and saves the trimmed value', async () => {
      // An address shown without being pinned (the DEV_MODE baked URL) still seeds the field.
      mockManualUrl = null;
      const { getByText, getByDisplayValue, getByTestId } = renderLanding();

      fireEvent.press(getByText('Advanced'));
      const input = getByDisplayValue(SERVER);
      fireEvent.changeText(input, '  https://jarvis.example.com/  ');
      await act(async () => {
        fireEvent.press(getByTestId('server-url-save'));
      });

      expect(mockSetManualUrl).toHaveBeenCalledWith('https://jarvis.example.com');
    });

    it('rejects an address without http:// or https://', async () => {
      const { getByDisplayValue, getByTestId } = renderLanding();

      fireEvent.changeText(getByDisplayValue(SERVER), '192.168.1.5:7700');
      await act(async () => {
        fireEvent.press(getByTestId('server-url-save'));
      });

      expect(mockSetManualUrl).not.toHaveBeenCalled();
      expect(getByTestId('server-url-error')).toHaveTextContent('Start the address with http:// or https://.');
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('clears a hand-set address', async () => {
      const { getByTestId } = renderLanding();

      await act(async () => {
        fireEvent.press(getByTestId('server-url-clear'));
      });

      expect(mockSetManualUrl).toHaveBeenCalledWith(null);
    });

    it('says the server is unreachable in household words, the detail under Advanced', () => {
      mockFallbackMessage = `Can't reach the server at ${SERVER}. Check the URL or your connection.`;
      const { getByTestId, getByText } = renderLanding();

      expect(getByTestId('landing-unreachable')).toHaveTextContent(
        "This phone can't reach your Jarvis right now. Check that it's on your home Wi-Fi.",
      );
      expect(getByText(/Can't reach the server at/)).toBeTruthy();
    });
  });
});
