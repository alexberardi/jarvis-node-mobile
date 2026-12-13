#!/usr/bin/env bash
# Builds the production iOS app on the Mac mini and uploads it to TestFlight: no EAS, no certificate files.
# Xcode signs with the App Store Connect API key (cloud-managed distribution certificate, created at export)
# and the export uploads straight to App Store Connect, which picks the next build number.
# Run by scripts/mini/watch-main.sh from a checkout of main. Needs, from ~/.jarvis-asc/env:
#   ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID   an App Store Connect team API key with the Admin role
set -euo pipefail
for k in ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID; do
  [[ -n "${!k:-}" ]] || { echo "$k is not set." >&2; exit 1; }
done
cd "$(dirname "$0")/../.."
team=$(jq -r .expo.ios.appleTeamId app.json)
export EXPO_PUBLIC_PANTRY_URL=https://pantry-api.jarvisautomation.io # eas.json production profile

npm ci --no-audit --no-fund
npx expo prebuild --platform ios --clean --no-install
(cd ios && pod install --repo-update)
workspace=$(ls -d ios/*.xcworkspace)
scheme=$(basename "$workspace" .xcworkspace)
auth=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH"
      -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

xcodebuild archive -workspace "$workspace" -scheme "$scheme" -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/app.xcarchive" "${auth[@]}" \
  DEVELOPMENT_TEAM="$team" CODE_SIGNING_ALLOWED=NO # signed at export: no keychain or devices needed

cat > "$out/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$team</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><true/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$out/app.xcarchive" -exportPath "$out/export" \
  -exportOptionsPlist "$out/export.plist" "${auth[@]}"
echo "Uploaded. TestFlight shows it once Apple finishes processing (usually 5–15 minutes)."
