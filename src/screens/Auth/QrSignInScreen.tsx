import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Appbar, Button, Text, useTheme } from 'react-native-paper';

import { useAuth } from '../../auth/AuthContext';
import { useConfig } from '../../contexts/ConfigContext';
import { AuthStackParamList } from '../../navigation/types';
import { fetchServiceUrls } from '../../services/configDiscoveryService';
import {
  parseSigninUrl,
  peekPendingSignin,
  sameServer,
  serverHost,
  setPendingSignin,
  SigninLink,
  takePendingSignin,
} from '../../utils/signinLink';

type Props = NativeStackScreenProps<AuthStackParamList, 'QrSignIn'>;

type Problem = 'expired' | 'otherJarvis' | 'used' | 'unreachable' | 'failed' | 'noServer' | 'signedIn';

export const PROBLEMS: Record<Problem, string> = {
  expired: 'This code has expired. Show a new one on your computer and scan again.',
  otherJarvis:
    'This code is for a different Jarvis. Show a new one on the Jarvis you want to use and scan again.',
  used: 'This code was already used. Show a new one on your computer and scan again.',
  unreachable:
    "This phone can't reach your Jarvis. Make sure it's on the same Wi-Fi as your computer, then scan again.",
  failed: "Jarvis couldn't sign you in. Show a new code on your computer and scan again.",
  noServer: 'Open Jarvis on your home Wi-Fi and scan again, or enter your server under Advanced.',
  signedIn: 'This phone is already signed in to Jarvis. Sign out first to sign in as someone else.',
};

const NOT_A_CODE = "That isn't a Jarvis sign-in code. Scan the one Jarvis shows on your computer.";

/**
 * QR sign-in (SIMPLE-SETUP N2): scans the code the web app shows, or redeems a link the
 * phone's camera opened (App.tsx). A link with no server signs in on the server the app
 * already knows. A link naming another server first asks "Sign in to Jarvis at <host>?";
 * on Sign in it is redeemed there, and only once that signed in does the app point itself at
 * the server (which remounts it, signed in). Cancel, or a failed code, leaves the phone on its
 * old server. A phone holding a session refuses links.
 */
const QrSignInScreen = ({ navigation }: Props) => {
  const theme = useTheme();
  const {
    loginWithCode,
    state: { hasStoredSession },
  } = useAuth();
  const { config, manualUrl, fallbackMessage, setManualUrl } = useConfig();
  const [permission, requestPermission] = useCameraPermissions();

  const [working, setWorking] = useState(() => peekPendingSignin() !== null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  // A link naming a server other than the phone's, waiting for Sign in or Cancel.
  const [confirm, setConfirm] = useState<SigninLink | null>(null);
  const running = useRef(false);

  const fail = useCallback((p: Problem) => {
    setProblem(p);
    setWorking(false);
  }, []);

  const failFromError = useCallback(
    (err: unknown, otherServer = false) => {
      const response = (err as { response?: { status?: number } })?.response;
      const refused = otherServer ? 'otherJarvis' : 'expired';
      fail(!response ? 'unreachable' : response.status === 401 ? refused : 'failed');
    },
    [fail],
  );

  const redeem = useCallback(async () => {
    const link = takePendingSignin();
    if (!link) {
      setWorking(false);
      return;
    }
    if (hasStoredSession) return fail('signedIn');
    const current = manualUrl ?? config.configServiceUrl;
    if (link.server && !sameServer(link.server, current)) {
      // Another server: ask first. Nothing is redeemed or changed until Sign in.
      setConfirm(link);
      setWorking(false);
      return;
    }
    // A link with no server (behind a tunnel or proxy) signs in on the server the app knows.
    if (!current) return fail('noServer');
    if (fallbackMessage || !config.authBaseUrl) return fail('unreachable');
    try {
      // On success the app swaps to the signed-in screens; this one goes away.
      await loginWithCode(link.code);
    } catch (err: unknown) {
      failFromError(err);
    }
  }, [config.authBaseUrl, config.configServiceUrl, fail, failFromError, fallbackMessage, hasStoredSession, loginWithCode, manualUrl]);

  /** Sign in on the confirmed link's server, and only once that worked point the app there. */
  const signInElsewhere = useCallback(
    async (link: SigninLink & { server: string }) => {
      if (hasStoredSession) return fail('signedIn');
      try {
        const target = await fetchServiceUrls(link.server);
        if (!target) return fail('unreachable');
        await loginWithCode(link.code, { configServiceUrl: link.server, authBaseUrl: target.authBaseUrl });
      } catch (err: unknown) {
        // A 401 here is the link's server refusing the code: say it's another Jarvis, not "expired".
        return failFromError(err, true);
      }
      // Signed in on the link's server: point the app there. It remounts and restores the session.
      await setManualUrl(link.server);
    },
    [fail, failFromError, hasStoredSession, loginWithCode, setManualUrl],
  );

  const confirmSignIn = () => {
    const link = confirm;
    if (!link?.server || running.current) return;
    setConfirm(null);
    running.current = true;
    setWorking(true);
    signInElsewhere({ ...link, server: link.server }).finally(() => {
      running.current = false;
    });
  };

  const cancelSignIn = () => {
    setConfirm(null);
    navigation.goBack();
  };

  useEffect(() => {
    if (!working || running.current) return;
    running.current = true;
    redeem().finally(() => {
      running.current = false;
    });
  }, [working, redeem]);

  const handleScanned = useCallback(
    ({ data }: { data: string }) => {
      if (working) return;
      const link = parseSigninUrl(data);
      if (!link) {
        setScanError(NOT_A_CODE);
        return;
      }
      if (!setPendingSignin(link)) {
        setScanError(PROBLEMS.used);
        return;
      }
      setScanError(null);
      setProblem(null);
      setWorking(true);
    },
    [working],
  );

  const scanAgain = () => {
    setProblem(null);
    setScanError(null);
  };

  const header = (
    <Appbar.Header>
      <Appbar.BackAction onPress={() => navigation.goBack()} color={theme.colors.onSurface} />
      <Appbar.Content title="Scan the code" />
    </Appbar.Header>
  );

  // Each state is its own mount (key): swapping children in place made Fabric re-parent a View
  // it had flattened, and confirm → working → problem within a frame crashed Android (#196).
  if (working) {
    return (
      <View key="working" style={styles.container}>
        {header}
        <View style={styles.center} testID="qr-signin-working">
          <ActivityIndicator size="large" />
          <Text variant="bodyLarge">Signing you in…</Text>
        </View>
      </View>
    );
  }

  if (confirm?.server) {
    return (
      <View key="confirm" style={styles.container}>
        {header}
        <View style={styles.center}>
          <Text testID="qr-signin-confirm" variant="titleMedium" style={styles.sentence}>
            Sign in to Jarvis at {serverHost(confirm.server)}?
          </Text>
          <View style={styles.buttons}>
            <Button testID="qr-signin-cancel" mode="outlined" onPress={cancelSignIn}>
              Cancel
            </Button>
            <Button testID="qr-signin-confirm-button" mode="contained" onPress={confirmSignIn}>
              Sign in
            </Button>
          </View>
        </View>
      </View>
    );
  }

  if (problem) {
    return (
      <View key="problem" style={styles.container}>
        {header}
        <View style={styles.center}>
          <Text testID="qr-signin-problem" variant="bodyLarge" style={styles.sentence}>
            {PROBLEMS[problem]}
          </Text>
          <Button testID="qr-signin-scan-again" mode="contained" onPress={scanAgain}>
            Scan again
          </Button>
        </View>
      </View>
    );
  }

  if (!permission) {
    return (
      <View key="permission" style={styles.container}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View key="camera-denied" style={styles.container}>
        {header}
        <View style={styles.center}>
          <Text variant="bodyLarge" style={styles.sentence}>
            Jarvis needs the camera to scan the code on your computer.
          </Text>
          <Button testID="qr-signin-allow-camera" mode="contained" onPress={requestPermission}>
            Allow camera
          </Button>
        </View>
      </View>
    );
  }

  return (
    <View key="camera" style={styles.container}>
      {header}
      <Text variant="bodyLarge" style={styles.intro}>
        Open Jarvis on your computer and point this phone at the sign-in code.
      </Text>
      <View style={styles.scanner}>
        <CameraView
          testID="qr-signin-camera"
          style={styles.camera}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleScanned}
        />
        <View style={styles.overlay} pointerEvents="none">
          <View style={styles.frame} />
        </View>
      </View>
      {scanError && (
        <Text testID="qr-signin-scan-error" variant="bodyMedium" style={[styles.intro, { color: theme.colors.error }]}>
          {scanError}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    padding: 24,
  },
  sentence: {
    textAlign: 'center',
  },
  buttons: {
    flexDirection: 'row',
    gap: 12,
  },
  intro: {
    padding: 16,
    textAlign: 'center',
  },
  scanner: {
    flex: 1,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  frame: {
    width: 250,
    height: 250,
    borderWidth: 2,
    borderColor: 'white',
    borderRadius: 16,
  },
});

export default QrSignInScreen;
