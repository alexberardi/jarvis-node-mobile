#!/usr/bin/env bash
# Fails unless the app in an exported .ipa (or an .app) is signed with what push and universal links need:
# aps-environment=production and a com.apple.developer.associated-domains entry. ios-testflight.sh runs it
# before it uploads, so a build that would never get a push token stops here instead of reaching TestFlight.
# Usage: check-ipa-entitlements.sh <App.ipa|App.app>
set -euo pipefail
src=${1:?usage: check-ipa-entitlements.sh <App.ipa|App.app>}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/entitlements.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
if [[ $src == *.ipa ]]; then
  unzip -q "$src" -d "$tmp/ipa"
  apps=("$tmp"/ipa/Payload/*.app)
  app=${apps[0]}
else
  app=$src
fi
[[ -d $app ]] || { echo "No app found in $src." >&2; exit 1; }

codesign -d --entitlements - --xml "$app" > "$tmp/entitlements.plist" 2>/dev/null ||
  { echo "$(basename "$app") is not signed." >&2; exit 1; }
# An app signed with no entitlements prints nothing, and PlistBuddy reports its errors on stdout.
[[ -s $tmp/entitlements.plist ]] || plutil -create xml1 "$tmp/entitlements.plist"
get() { local v; v=$(/usr/libexec/PlistBuddy -c "Print :$1" "$tmp/entitlements.plist" 2>/dev/null) && echo "$v"; true; }
problems=()
aps=$(get aps-environment)
[[ $aps == production ]] || problems+=("aps-environment is '${aps:-missing}', not 'production': the app gets no push token")
[[ $(get com.apple.developer.associated-domains:0) ]] ||
  problems+=("com.apple.developer.associated-domains is missing: universal links (the Jarvis control) open the browser")

echo "Entitlements of $(basename "$app"):"
plutil -p "$tmp/entitlements.plist" 2>/dev/null || echo "  (none)"
if ((${#problems[@]})); then
  printf 'Entitlement check failed: %s\n' "${problems[@]}" >&2
  exit 1
fi
echo "Entitlement check passed."
