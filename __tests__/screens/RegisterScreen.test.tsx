import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import RegisterScreen from '../../src/screens/Auth/RegisterScreen';
import { lightTheme } from '../../src/theme';
import { setPushNotificationsEnabled } from '../../src/services/pushNotificationService';
import authApi from '../../src/api/authApi';

const mockRegister = jest.fn();
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    register: mockRegister,
  }),
}));

jest.mock('../../src/api/authApi', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), defaults: { baseURL: '' } },
}));

jest.mock('../../src/services/pushNotificationService', () => ({
  setPushNotificationsEnabled: jest.fn().mockResolvedValue(undefined),
}));

const mockNavigation = {
  navigate: mockNavigate,
  goBack: mockGoBack,
} as any;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

describe('RegisterScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should render the Join a home header, its sentence and the Join button', () => {
    const { getByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    expect(getByText('Join a home')).toBeTruthy();
    expect(getByText(/Enter the invite code someone in your home gave you/)).toBeTruthy();
    expect(getByText('Join')).toBeTruthy();
  });

  it('checks a prefilled invite code on arrival and names the home', async () => {
    (authApi.get as jest.Mock).mockResolvedValue({ data: { valid: true, household_name: 'Avery Household' } });

    const { getByTestId, getByDisplayValue } = render(
      <RegisterScreen navigation={mockNavigation} route={{ params: { inviteCode: 'ab12cd34' } } as any} />,
      { wrapper }
    );

    expect(getByDisplayValue('AB12CD34')).toBeTruthy();
    await waitFor(() => {
      expect(getByTestId('register-invite-valid')).toHaveTextContent("You'll join: Avery Household");
    });
    expect(authApi.get).toHaveBeenCalledWith('/invites/AB12CD34/validate');
  });

  it('says plainly when an invite code does not work', async () => {
    (authApi.get as jest.Mock).mockResolvedValue({ data: { valid: false, household_name: null } });

    const { getByTestId } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    fireEvent.changeText(getByTestId('register-invite-input'), 'zzzzzzzz');
    fireEvent(getByTestId('register-invite-input'), 'blur');

    await waitFor(() => {
      expect(getByTestId('register-invite-invalid')).toHaveTextContent("This invite code doesn't work. Ask for a new one.");
    });
    expect(authApi.get).toHaveBeenCalledWith('/invites/ZZZZZZZZ/validate');
  });

  it('should have link to login', () => {
    const { getByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const loginLink = getByText('I already have an account');
    expect(loginLink).toBeTruthy();

    fireEvent.press(loginLink);
    expect(mockNavigate).toHaveBeenCalledWith('Login');
  });

  it('should call register on valid form submission', async () => {
    mockRegister.mockResolvedValue(undefined);

    const { getAllByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const emailInputs = getAllByText('Email');
    fireEvent.changeText(emailInputs[emailInputs.length - 1], 'new@example.com');

    const passwordInputs = getAllByText('Password');
    fireEvent.changeText(passwordInputs[passwordInputs.length - 1], 'Password1');

    const confirmInputs = getAllByText('Confirm Password');
    fireEvent.changeText(confirmInputs[confirmInputs.length - 1], 'Password1');

    const createButtons = getAllByText('Join');
    fireEvent.press(createButtons[createButtons.length - 1]);

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledWith('new@example.com', 'Password1', undefined, undefined);
    });
  });

  it('should render the push notifications checkbox unchecked by default (opt-in)', () => {
    const { getByRole } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const checkbox = getByRole('checkbox');
    expect(checkbox.props.accessibilityState?.checked).toBe(false);
  });

  it('should opt out of push (setPushNotificationsEnabled(false)) when submitting without checking', async () => {
    mockRegister.mockResolvedValue(undefined);

    const { getAllByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const emailInputs = getAllByText('Email');
    fireEvent.changeText(emailInputs[emailInputs.length - 1], 'new@example.com');

    const passwordInputs = getAllByText('Password');
    fireEvent.changeText(passwordInputs[passwordInputs.length - 1], 'Password1');

    const confirmInputs = getAllByText('Confirm Password');
    fireEvent.changeText(confirmInputs[confirmInputs.length - 1], 'Password1');

    const createButtons = getAllByText('Join');
    fireEvent.press(createButtons[createButtons.length - 1]);

    await waitFor(() => {
      expect(setPushNotificationsEnabled).toHaveBeenCalledWith(false);
    });
    expect(setPushNotificationsEnabled).not.toHaveBeenCalledWith(true);
  });

  it('should display error on registration failure', async () => {
    mockRegister.mockRejectedValue({
      response: { data: { detail: 'Email already exists' } },
    });

    const { getAllByText, getByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const emailInputs = getAllByText('Email');
    fireEvent.changeText(emailInputs[emailInputs.length - 1], 'existing@example.com');

    const passwordInputs = getAllByText('Password');
    fireEvent.changeText(passwordInputs[passwordInputs.length - 1], 'Password1');

    const confirmInputs = getAllByText('Confirm Password');
    fireEvent.changeText(confirmInputs[confirmInputs.length - 1], 'Password1');

    const createButtons = getAllByText('Join');
    fireEvent.press(createButtons[createButtons.length - 1]);

    await waitFor(() => {
      expect(getByText('Email already exists')).toBeTruthy();
    });
  });

  it('should show password validation errors', () => {
    const { getAllByText, getByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const emailInputs = getAllByText('Email');
    fireEvent.changeText(emailInputs[emailInputs.length - 1], 'test@example.com');

    const passwordInputs = getAllByText('Password');
    fireEvent.changeText(passwordInputs[passwordInputs.length - 1], 'short');

    expect(getByText('Password must be at least 8 characters.')).toBeTruthy();
  });

  it('should show uppercase requirement error', () => {
    const { getAllByText, getByText } = render(
      <RegisterScreen navigation={mockNavigation} route={{} as any} />,
      { wrapper }
    );

    const emailInputs = getAllByText('Email');
    fireEvent.changeText(emailInputs[emailInputs.length - 1], 'test@example.com');

    const passwordInputs = getAllByText('Password');
    fireEvent.changeText(passwordInputs[passwordInputs.length - 1], 'lowercase1');

    expect(getByText('Add at least one uppercase letter.')).toBeTruthy();
  });
});
