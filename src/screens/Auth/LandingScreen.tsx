import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  Button,
  HelperText,
  IconButton,
  List,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../auth/AuthContext';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import { useConfig } from '../../contexts/ConfigContext';
import { AuthStackParamList } from '../../navigation/types';
import { useThemePreference } from '../../theme/ThemeProvider';
import { peekPendingSignin } from '../../utils/signinLink';

type Props = NativeStackScreenProps<AuthStackParamList, 'Landing'>;

/**
 * PhoneWelcome (SIMPLE-SETUP screen map, Phone 1): scan the code the computer shows, join
 * with an invite, or sign in with email. The server address is typed only under Advanced
 * (S2: open when one was set by hand).
 */
const LandingScreen = ({ navigation }: Props) => {
  const { isDark, toggleTheme } = useThemePreference();
  const { fallbackMessage, config, manualUrl, setManualUrl } = useConfig();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const signOutNotice = useAuth().state.signOutNotice;

  // The app signed the user out on its own (password reset, dead session):
  // skip the landing page and put them on Login, where the notice explains
  // why. Once per notice, so backing out to Landing isn't bounced again.
  useEffect(() => {
    if (signOutNotice) navigation.navigate('Login');
  }, [signOutNotice, navigation]);

  // A sign-in link the camera opened while this screen wasn't up yet: carry on with it.
  useEffect(() => {
    if (peekPendingSignin()) navigation.navigate('QrSignIn');
  }, [navigation]);

  const displayUrl = manualUrl || config.configServiceUrl || null;

  const [advancedOpen, setAdvancedOpen] = useState(!!manualUrl);
  const [urlInput, setUrlInput] = useState(displayUrl || '');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [needsServer, setNeedsServer] = useState(false);

  const handleSaveUrl = async () => {
    const trimmed = urlInput.trim().replace(/\/+$/, '');
    if (!trimmed) {
      setUrlError('Enter the server address.');
      return;
    }
    if (!/^https?:\/\//.test(trimmed)) {
      setUrlError('Start the address with http:// or https://.');
      return;
    }
    setUrlError(null);
    setNeedsServer(false);
    await setManualUrl(trimmed);
  };

  const handleClearUrl = async () => {
    setUrlInput('');
    setUrlError(null);
    await setManualUrl(null);
  };

  // Email sign-in and invites need a server to talk to; the QR code brings its own.
  const goTo = (screen: 'Login' | 'Register') => {
    if (!displayUrl) {
      setNeedsServer(true);
      setAdvancedOpen(true);
      return;
    }
    navigation.navigate(screen);
  };

  return (
    // Advanced's server address is at the bottom of the page: keep it above the keyboard.
    <KeyboardSafeView iosBehavior="padding">
      <ScrollView
        contentContainerStyle={[styles.container, { paddingTop: insets.top + 48 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.topBar, { top: insets.top + 8 }]}>
          <IconButton
            icon={isDark ? 'weather-sunny' : 'weather-night'}
            onPress={toggleTheme}
            accessibilityLabel="Toggle dark mode"
          />
        </View>

        <View style={styles.content}>
          <Text variant="displaySmall" style={styles.title}>
            Jarvis
          </Text>
          <Text variant="bodyLarge" style={styles.subtitle}>
            Connect this phone to your home's Jarvis.
          </Text>
        </View>

        {fallbackMessage && (
          <HelperText testID="landing-unreachable" type="error" visible style={styles.centered}>
            This phone can't reach your Jarvis right now. Check that it's on your home Wi-Fi.
          </HelperText>
        )}

        <View style={styles.buttons}>
          <Button
            testID="landing-scan-button"
            mode="contained"
            icon="qrcode-scan"
            onPress={() => navigation.navigate('QrSignIn')}
          >
            Scan the code
          </Button>
          <Text variant="bodySmall" style={[styles.centered, { color: theme.colors.onSurfaceVariant }]}>
            Open Jarvis on your computer: it shows a code to scan.
          </Text>
          <Button testID="landing-register-button" mode="outlined" onPress={() => goTo('Register')}>
            I have an invite
          </Button>
          <Button testID="landing-login-button" mode="text" onPress={() => goTo('Login')}>
            Sign in with email
          </Button>
          {needsServer && !displayUrl && (
            <HelperText testID="landing-needs-server" type="error" visible style={styles.centered}>
              Scan the code on your computer first, or enter your server under Advanced.
            </HelperText>
          )}
        </View>

        <List.Accordion
          testID="landing-advanced"
          title="Advanced"
          expanded={advancedOpen}
          onPress={() => setAdvancedOpen((open) => !open)}
          style={styles.advanced}
        >
          <View style={styles.advancedBody}>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              The address of your Jarvis server's config service, if you can't scan the code.
            </Text>
            <TextInput
              testID="server-url-input"
              mode="outlined"
              label="Server address"
              value={urlInput}
              onChangeText={(text) => {
                setUrlInput(text);
                setUrlError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://192.168.1.100:7700"
            />
            {urlError && (
              <HelperText testID="server-url-error" type="error" visible>
                {urlError}
              </HelperText>
            )}
            {fallbackMessage && (
              <HelperText type="error" visible>
                {fallbackMessage}
              </HelperText>
            )}
            <View style={styles.advancedActions}>
              {manualUrl && (
                <Button testID="server-url-clear" onPress={handleClearUrl} textColor={theme.colors.error}>
                  Clear
                </Button>
              )}
              <Button testID="server-url-save" mode="contained-tonal" onPress={handleSaveUrl}>
                Save
              </Button>
            </View>
          </View>
        </List.Accordion>
      </ScrollView>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
  },
  topBar: {
    position: 'absolute',
    right: 8,
    flexDirection: 'row',
    zIndex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 200,
  },
  title: {
    fontWeight: 'bold',
    marginBottom: 16,
  },
  subtitle: {
    textAlign: 'center',
    opacity: 0.7,
    paddingHorizontal: 32,
  },
  centered: {
    textAlign: 'center',
  },
  buttons: {
    gap: 12,
    marginVertical: 24,
  },
  advanced: {
    backgroundColor: 'transparent',
  },
  advancedBody: {
    gap: 8,
    paddingBottom: 24,
  },
  advancedActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
});

export default LandingScreen;
