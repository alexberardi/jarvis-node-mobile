#!/usr/bin/env bash
# Builds the production iOS app on the Mac mini and uploads it to TestFlight: no EAS, no certificate files.
# Xcode signs with the App Store Connect API key (cloud-managed distribution certificate, created at export)
# and the export uploads to App Store Connect, which picks the next build number. Before the upload it checks
# the signed app keeps its push and universal-link entitlements (check-ipa-entitlements.sh); NO_UPLOAD=1 stops
# after that check. Run by scripts/mini/watch-main.sh from a checkout of main. Needs, from ~/.jarvis-asc/env:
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
# Export signs with only the entitlements the archived app declares, and an unsigned app declares none.
scripts/mini/sign-archive-entitlements.sh "$out/app.xcarchive" "ios/$scheme.xcodeproj"

# destination: export signs the app here, upload signs it and sends it to App Store Connect.
export_archive() {
  cat > "$out/export-$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$1</string>
  <key>teamID</key><string>$team</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><true/>
</dict></plist>
PLIST
  xcodebuild -exportArchive -archivePath "$out/app.xcarchive" -exportPath "$out/export-$1" \
    -exportOptionsPlist "$out/export-$1.plist" "${auth[@]}"
}
# Sign locally first and check the signed app has push and universal links before anything is uploaded.
# The upload is a second export of the same archive with the same options, so it signs the same way; it
# stays an export (not altool) because that is what picks the next build number on App Store Connect.
export_archive export
ipas=("$out"/export-export/*.ipa)
scripts/mini/check-ipa-entitlements.sh "${ipas[0]}"
[[ -z ${NO_UPLOAD:-} ]] || { echo "NO_UPLOAD is set: signed and checked, not uploaded."; exit 0; }
export_archive upload
echo "Uploaded. TestFlight shows it once Apple finishes processing (usually 5–15 minutes)."
