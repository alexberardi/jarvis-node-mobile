# jarvis-node-mobile

Expo/React Native mobile app for Pi Zero node provisioning, device discovery, and home automation control.

## Quick Reference

```bash
# Install
npm install

# Development
npm start              # Expo dev server
npm run ios            # iOS simulator
npm run android        # Android emulator

# Tests
npm test
npm run test:coverage
```

## Architecture

```
jarvis-node-mobile/
├── App.tsx                # Root (Auth + Config + Theme + Query providers)
├── src/
│   ├── auth/              # AuthContext, token management
│   ├── screens/
│   │   ├── Auth/          # Login, registration
│   │   ├── Home/          # Main dashboard
│   │   ├── Devices/       # Paired device list
│   │   ├── Provisioning/  # Node setup flow (QR, WiFi config)
│   │   ├── Rooms/         # Room management
│   │   ├── SmartHome/     # Home Assistant integration
│   │   ├── ImportKey/     # Private key import
│   │   └── Settings/      # App settings
│   ├── navigation/        # RootNavigator, tab layout
│   ├── services/
│   │   ├── configDiscoveryService.ts   # Resolve service URLs from the user-entered server URL
│   │   ├── configPushService.ts        # Push config to nodes
│   │   ├── haApiService.ts             # Home Assistant API
│   │   ├── haDiscoveryService.ts       # HA auto-discovery
│   │   ├── networkDiscoveryService.ts  # Network scanning
│   │   ├── oauthService.ts             # OAuth flows
│   │   ├── qrImportService.ts          # QR code parsing
│   │   └── qrPayloadService.ts         # QR payload generation
│   ├── components/        # Reusable UI components
│   ├── contexts/          # ConfigContext (global config)
│   ├── theme/             # Light/dark mode
│   ├── hooks/             # Custom React hooks
│   ├── config/            # env.ts (API URLs)
│   └── api/               # API clients
├── modules/
│   └── jarvis-crypto/     # Local encryption module
├── __tests__/             # Jest test suite
└── ios/                   # Xcode project
```

## Tech Stack

- **Expo 54** + React Native 0.81 + React 19 + TypeScript
- **React Navigation 7** (bottom tabs + native stacks)
- **React Native Paper** (Material Design UI)
- **React Query 5** (data fetching)
- **expo-camera** (QR scanning)
- **expo-secure-store** (OS keychain): JWT access/refresh tokens + K2 node-encryption keys. Supports opt-in biometric login (`requireAuthentication` on the refresh token).

## Key Features

- **QR Code Provisioning**: Scan QR to pair Pi Zero nodes
- **WiFi Configuration**: Push WiFi credentials to headless nodes
- **Home Assistant**: Device discovery and control
- **Server URL**: the user enters the jarvis-config-service URL on the landing screen (no network discovery); the app resolves the other service URLs from it
- **Secure Storage**: JWTs (access + refresh) live in the OS keychain via SecureStore (`src/services/tokenStorage.ts`), NOT AsyncStorage — only the non-secret user blob + active-household id are in AsyncStorage (`src/config/storageKeys.ts`). Both token stores are cleared by `src/services/clearUserData.ts`. K2 node-encryption keys also use SecureStore (kept across logout, user-scoped).
- **Home presence** (opt-in): the phone reports only `home`/`away` — the precise home coordinate stays on-device (`src/services/presenceService.ts`). Foreground sampling (`usePresence` → `reportIfChanged`, While-Using location) runs on **both** platforms. True background geofencing (`src/services/backgroundPresenceTask.ts`, Always-location) is **iOS-only**: the Android build ships without `ACCESS_BACKGROUND_LOCATION` — Play gates it behind a per-release declaration + demo-video review, which blocks submission. `app.json` both omits it and lists it under `android.blockedPermissions` (a `tools:node="remove"` that survives manifest merge and an incremental `expo prebuild`, which is otherwise **additive** for permissions). Every runtime path is gated on the single constant `BACKGROUND_PRESENCE_SUPPORTED`; the Android switch is hidden and `rearmIfNeeded` tears down whatever an older build left armed. Don't re-add the permission without the Play declaration.
- **Biometric login** (opt-in): the durable refresh token is rewritten with SecureStore `requireAuthentication: true`, so cold-boot session restore (`AuthContext.bootstrapAuth`) requires Face ID / Touch ID. Only the refresh token is gated (access token + K2 stay ungated for unattended refresh / device-control). A failure/cancel always falls back to email+password — there is no OS passcode fallback in the keychain prompt, so the password path is the sole safety net by design. Enable via the Login-screen checkbox or Settings → Security.

## Environment

API URLs configured in `src/config/env.ts`. Dev mode uses localhost.

## Deployment

- **EAS Build** profiles: development, staging, production
- **CI/CD**: `.github/workflows/ci.yml`. Every PR and push runs the type check (`npx tsc --noEmit`) and Jest (`npm test -- --ci --coverage`). Every push to `main` (or a manual dispatch) also builds Android on the runner with the `production` profile and submits it to Google Play internal testing.
- **iOS builds on the Mac mini** (`jarvis@10.0.0.210`), not GitHub. A launchd agent runs `scripts/mini/watch-main.sh` every 5 minutes: when `main` has a new commit and CI's type check and tests passed on it, it builds it with `scripts/mini/ios-testflight.sh` (Expo prebuild + `xcodebuild`, signed and uploaded with the App Store Connect API key) and posts the result to the commit as the `iOS TestFlight (Mac mini)` status. Only `main` runs there: pull requests never run code on the mini. Logs: `~/.jarvis-ios-build/logs/` on the mini. The archive is ad-hoc signed with each target's entitlements file (`sign-archive-entitlements.sh`), because export keeps only the entitlements the archived app declares. The build then fails before upload unless the signed app has `aps-environment=production` and associated-domains (`check-ipa-entitlements.sh`). Test both with `scripts/mini/test-entitlements.sh` (macOS; elsewhere it exits 2, "not run").
  Install (once, on the mini): put the API key at `~/.jarvis-asc/key.p8` (mode 600) and `ASC_KEY_PATH`, `ASC_KEY_ID`, `ASC_ISSUER_ID` in `~/.jarvis-asc/env`; copy `scripts/mini/watch-main.sh` to `~/.jarvis-ios-build/` and `scripts/mini/io.jarvis.node-mobile-ios.plist` to `~/Library/LaunchAgents/`, then `launchctl load` it. Copy the watcher again when it changes on `main`. Store listing text and screenshots are pushed by `scripts/store/` (run by the user only).
- iOS and Android supported

## Merging (agents)

**A merge to `main` ships to testers.** Every push to `main` runs `.github/workflows/ci.yml`, which builds Android with the `production` EAS profile and submits it to Play internal testing, and the Mac mini then builds iOS and uploads it to TestFlight (see Deployment). Treat every merge as a release to the user's household.

**Verify** before opening a PR (the same gates CI runs on every PR, `.github/workflows/ci.yml`):

```bash
npm ci && npx tsc --noEmit && npm test -- --ci
```

An agent may squash-merge **its own** PR into `main` once every CI check has passed, then check main's CI (and the builds it starts, including the `iOS TestFlight (Mac mini)` status) after the merge. **Hold for the user's review** instead, with a note saying why, when the PR touches:

- release and native config: `eas.json`, `app.json`, `app.config.*`, `plugins/**`, `targets/**`, `native/**`, `ios/**`, `android/**`, `scripts/store/**`, `.github/**`;
- auth, crypto and pairing: `modules/jarvis-crypto/**`, `src/auth/**`, `src/services/tokenStorage.ts`, `src/services/clearUserData.ts`, `src/services/oauthService.ts`, `src/services/qr*Service.ts`, `src/services/*presence*`, `src/config/env.ts`;
- the test setup: `jest.config.js`, or deletes or renames a test (`**/__tests__/**`, `**/*.test.ts*`), or weakens one to get green;
- anything marked "needs review" by its author.

**Never** run `eas build`, `eas submit`, the `scripts/store/*` uploaders or any other store command by hand, never push a tag, and never trigger the deploy workflow manually: builds and submissions happen only on merge (GitHub CI for Android, the Mac mini for iOS). Never merge someone else's PR, never force-push to `main`.

## Dependencies

**Service Dependencies:**
- `jarvis-auth` (7701) — login, token management
- `jarvis-config-service` (7700) — service discovery
- `jarvis-command-center` (7703) — node registration

**Used By:**
- End users for node setup and home automation
