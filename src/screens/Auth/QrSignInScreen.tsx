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
  setPendingSignin,
  takePendingSignin,
} from '../../utils/signinLink';

type Props = NativeStackScreenProps<AuthStackParamList, 'QrSignIn'>;

type Problem = 'expired' | 'unreachable' | 'failed' | 'noServer' | 'signedIn';

export const PROBLEMS: Record<Problem, string> = {
  expired: 'This code has expired. Show a new one on your computer and scan again.',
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
 * already knows. A link naming another server is redeemed there first; only once that signed
 * in does the app point itself at the server (which remounts it, signed in). A failed code
 * leaves the phone on its old server. A phone holding a session refuses links.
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
  const running = useRef(false);

  const redeem = useCallback(async () => {
    const link = takePendingSignin();
    if (!link) {
      setWorking(false);
      return;
    }
    const fail = (p: Problem) => {
      setProblem(p);
      setWorking(false);
    };
    if (hasStoredSession) return fail('signedIn');
    const current = manualUrl ?? config.configServiceUrl;
    try {
      if (!link.server || sameServer(link.server, current)) {
        // A link with no server (behind a tunnel or proxy) signs in on the server the app knows.
        if (!current) return fail('noServer');
        if (fallbackMessage || !config.authBaseUrl) return fail('unreachable');
        // On success the app swaps to the signed-in screens; this one goes away.
        await loginWithCode(link.code);
        return;
      }
      const target = await fetchServiceUrls(link.server);
      if (!target) return fail('unreachable');
      await loginWithCode(link.code, { configServiceUrl: link.server, authBaseUrl: target.authBaseUrl });
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number } })?.response;
      return fail(!response ? 'unreachable' : response.status === 401 ? 'expired' : 'failed');
    }
    // Signed in on the link's server: point the app there. It remounts and restores the session.
    await setManualUrl(link.server);
  }, [config.authBaseUrl, config.configServiceUrl, fallbackMessage, hasStoredSession, loginWithCode, manualUrl, setManualUrl]);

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
        setScanError(PROBLEMS.expired);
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

  if (working) {
    return (
      <View style={styles.container}>
        {header}
        <View style={styles.center} testID="qr-signin-working">
          <ActivityIndicator size="large" />
          <Text variant="bodyLarge">Signing you in…</Text>
        </View>
      </View>
    );
  }

  if (problem) {
    return (
      <View style={styles.container}>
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
      <View style={styles.container}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.container}>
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
    <View style={styles.container}>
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
