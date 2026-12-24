import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState, useMemo, useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Appbar, Button, Checkbox, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { useAuth } from '../../auth/AuthContext';
import authApi from '../../api/authApi';
import { AuthStackParamList } from '../../navigation/types';
import { setPushNotificationsEnabled } from '../../services/pushNotificationService';
import KeyboardSafeView from '../../components/KeyboardSafeView';

type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;

/**
 * PhoneJoin (SIMPLE-SETUP screen map, Phone 2): join a home with an invite code. Once the
 * code checks out it names the home; then only an email and a password.
 * shortcut: the invite QR (N2) isn't built server-side yet; when it is, it should open this
 * screen with `inviteCode` set.
 */
const RegisterScreen = ({ navigation, route }: Props) => {
  const { register } = useAuth();
  const theme = useTheme();
  const initialInvite = (route?.params?.inviteCode ?? '').trim().toUpperCase();
  const [inviteCode, setInviteCode] = useState(initialInvite);
  const [inviteStatus, setInviteStatus] = useState<{ valid: boolean; household_name: string | null } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enablePush, setEnablePush] = useState(false);

  const validateInvite = useCallback(async (raw: string) => {
    const code = raw.trim();
    if (!code) { setInviteStatus(null); return; }
    try {
      const res = await authApi.get<{ valid: boolean; household_name: string | null }>(
        `/invites/${encodeURIComponent(code)}/validate`,
      );
      setInviteStatus(res.data);
    } catch {
      setInviteStatus({ valid: false, household_name: null });
    }
  }, []);

  const handleInviteBlur = useCallback(() => validateInvite(inviteCode), [inviteCode, validateInvite]);

  // A prefilled code is checked straight away, so the home's name shows on arrival.
  useEffect(() => {
    if (initialInvite) validateInvite(initialInvite);
  }, [initialInvite, validateInvite]);

  const isValidEmail = useMemo(() => /\S+@\S+\.\S+/.test(email.trim()), [email]);
  const passwordError = useMemo(() => {
    if (!password) return null;
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (!/[A-Z]/.test(password)) return 'Add at least one uppercase letter.';
    if (!/[a-z]/.test(password)) return 'Add at least one lowercase letter.';
    if (!/[0-9]/.test(password)) return 'Add at least one number.';
    return null;
  }, [password]);

  const handleRegister = async () => {
    setError(null);

    if (!isValidEmail) {
      setError('Enter a valid email address.');
      return;
    }
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      try {
        await setPushNotificationsEnabled(enablePush);
      } catch (pushErr) {
        console.error('[RegisterScreen] Failed to set push notification preference', pushErr);
        // Non-blocking — continue with registration
      }
      await register(email.trim(), password, undefined, inviteCode.trim() || undefined);
    } catch (err: unknown) {
      console.debug('[RegisterScreen] Registration failed:', err);
      const axiosError = err as { response?: { data?: { detail?: string } }; message?: string };
      const message =
        axiosError?.response?.data?.detail ||
        axiosError?.message ||
        'Unable to create account. Please try again.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const showInlineError = error || (!isValidEmail && email ? 'Enter a valid email.' : passwordError);

  return (
    <KeyboardSafeView>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} color={theme.colors.onSurface} />
        <Appbar.Content title="Join a home" />
      </Appbar.Header>
      <View style={styles.container}>
        <Text variant="bodyLarge">
          Enter the invite code someone in your home gave you, then pick your email and password.
        </Text>
        <TextInput
          testID="register-invite-input"
          label="Invite code"
          autoCapitalize="characters"
          value={inviteCode}
          onChangeText={(t) => { setInviteCode(t.toUpperCase()); setInviteStatus(null); }}
          onBlur={handleInviteBlur}
          maxLength={8}
          autoCorrect={false}
          style={{ fontFamily: 'monospace', letterSpacing: 4 }}
        />
        {inviteStatus?.valid && (
          <HelperText testID="register-invite-valid" type="info" visible style={{ color: theme.colors.primary }}>
            You'll join: {inviteStatus.household_name}
          </HelperText>
        )}
        {inviteStatus && !inviteStatus.valid && (
          <HelperText testID="register-invite-invalid" type="error" visible>
            This invite code doesn't work. Ask for a new one.
          </HelperText>
        )}
        <TextInput
          testID="register-email-input"
          label="Email"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          autoCorrect={false}
          error={!!email && !isValidEmail}
        />
        <TextInput
          testID="register-password-input"
          label="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          error={!!passwordError}
        />
        <TextInput
          testID="register-confirm-input"
          label="Confirm Password"
          secureTextEntry
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          error={!!confirmPassword && password !== confirmPassword}
        />

        <View style={styles.checkboxRow}>
          <Checkbox
            testID="register-push-checkbox"
            status={enablePush ? 'checked' : 'unchecked'}
            onPress={() => setEnablePush(!enablePush)}
          />
          <View style={{ flex: 1 }}>
            <Text variant="bodyMedium" onPress={() => setEnablePush(!enablePush)}>
              Enable push notifications
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Disable for a fully private, local-only experience. You can change this later in Settings.
            </Text>
          </View>
        </View>

        {showInlineError ? (
          <HelperText testID="register-error" type="error" visible>
            {showInlineError}
          </HelperText>
        ) : null}

        <Button
          testID="register-button"
          mode="contained"
          onPress={handleRegister}
          loading={loading}
          disabled={
            loading ||
            !email ||
            !password ||
            !confirmPassword ||
            !isValidEmail ||
            !!passwordError ||
            password !== confirmPassword
          }
        >
          Join
        </Button>
        <Button testID="register-login-link" mode="text" onPress={() => navigation.navigate('Login')}>
          I already have an account
        </Button>
      </View>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
});

export default RegisterScreen;
