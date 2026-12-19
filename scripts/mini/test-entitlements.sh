#!/usr/bin/env bash
# Tests sign-archive-entitlements.sh and check-ipa-entitlements.sh on a fake archive (macOS only: codesign).
# Usage: scripts/mini/test-entitlements.sh
set -uo pipefail
# Elsewhere every check would fail on the missing tools, not on a bug: say so and exit 2 (never 0).
if [[ $(uname 2>/dev/null) != Darwin ]] || ! command -v plutil > /dev/null || ! command -v codesign > /dev/null; then
  echo "needs macOS (plutil, codesign): not run" >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/entitlements.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT
failed=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; failed=1; }
expect() { # expect <0|1> <name> <command...>: the command exits 0 (0) or non-zero (1)
  local want=$1 name=$2 rc=0
  shift 2
  "$@" > "$tmp/out" 2>&1 || rc=$?
  if { [[ $want == 0 ]] && ((rc == 0)); } || { [[ $want == 1 ]] && ((rc != 0)); }; then pass "$name"; else
    fail "$name (exit $rc)"; sed 's/^/     /' "$tmp/out"
  fi
}
bundle() { # bundle <dir> <id>: a minimal code bundle whose executable is a copy of /usr/bin/true
  local name
  name=$(basename "${1%.*}")
  mkdir -p "$1"
  cp /usr/bin/true "$1/$name"
  plutil -create xml1 "$1/Info.plist"
  plutil -insert CFBundleExecutable -string "$name" "$1/Info.plist"
  plutil -insert CFBundleIdentifier -string "$2" "$1/Info.plist"
}
entitlements() { # entitlements <file> <aps-environment or ""> <associated domain or "">
  plutil -create xml1 "$1"
  [[ -n $2 ]] && plutil -insert aps-environment -string "$2" "$1"
  [[ -n $3 ]] && plutil -insert com\\.apple\\.developer\\.associated-domains -array "$1" &&
    plutil -insert com\\.apple\\.developer\\.associated-domains.0 -string "$3" "$1"
  return 0
}
has_entitlement() { codesign -d --entitlements - --xml "$1" 2>/dev/null | grep -q "$2"; }
ipa() { # ipa <app> <out.ipa>
  rm -rf "$tmp/Payload" && mkdir "$tmp/Payload" && cp -R "$1" "$tmp/Payload/" &&
    (cd "$tmp" && zip -qr "$2" Payload)
}

# A fake archive laid out like ios-testflight.sh's, with a framework and the JarvisControl extension.
app=$tmp/app.xcarchive/Products/Applications/JarvisAutomation.app
bundle "$app" com.jarvis.nodemobile
bundle "$app/Frameworks/hermes.framework" dev.hermesengine
bundle "$app/PlugIns/JarvisControl.appex" com.jarvis.nodemobile.controls
bundle "$app/PlugIns/JarvisControl.appex/Frameworks/Widget.framework" com.example.widget
mkdir -p "$tmp/ios/JarvisAutomation" "$tmp/ios/JarvisAutomation.xcodeproj"
entitlements "$tmp/ios/JarvisAutomation/JarvisAutomation.entitlements" development applinks:docs.jarvisautomation.dev
# The project as prebuild generates it, reduced to what the signing script reads.
cat > "$tmp/ios/JarvisAutomation.xcodeproj/project.pbxproj" <<'JSON'
{"objects": {
  "T1": {"isa": "PBXNativeTarget", "productReference": "P1", "buildConfigurationList": "L1"},
  "P1": {"isa": "PBXFileReference", "path": "JarvisAutomation.app"},
  "L1": {"isa": "XCConfigurationList", "buildConfigurations": ["D1", "R1"]},
  "D1": {"isa": "XCBuildConfiguration", "name": "Debug", "buildSettings": {"CODE_SIGN_ENTITLEMENTS": "nope.entitlements"}},
  "R1": {"isa": "XCBuildConfiguration", "name": "Release", "buildSettings": {"CODE_SIGN_ENTITLEMENTS": "JarvisAutomation/JarvisAutomation.entitlements"}},
  "T2": {"isa": "PBXNativeTarget", "productReference": "P2", "buildConfigurationList": "L2"},
  "P2": {"isa": "PBXFileReference", "path": "JarvisControl.appex"},
  "L2": {"isa": "XCConfigurationList", "buildConfigurations": ["R2"]},
  "R2": {"isa": "XCBuildConfiguration", "name": "Release", "buildSettings": {}}
}}
JSON
for f in "$app" "$app/Frameworks/hermes.framework" "$app/PlugIns/JarvisControl.appex" \
  "$app/PlugIns/JarvisControl.appex/Frameworks/Widget.framework"; do codesign --remove-signature "$f/$(basename "${f%.*}")"; done

expect 1 "check: an unsigned app fails" "$here/check-ipa-entitlements.sh" "$app"
expect 0 "sign: the unsigned archive signs ad-hoc (no keychain)" \
  "$here/sign-archive-entitlements.sh" "$tmp/app.xcarchive" "$tmp/ios/JarvisAutomation.xcodeproj"
expect 0 "sign: the whole app verifies, nested code included" codesign --verify --deep --strict "$app"
expect 0 "sign: the app carries aps-environment" has_entitlement "$app" aps-environment
expect 0 "sign: the app carries associated-domains" has_entitlement "$app" applinks:docs.jarvisautomation.dev
expect 1 "sign: the extension gets no entitlements it doesn't declare" \
  has_entitlement "$app/PlugIns/JarvisControl.appex" aps-environment
expect 1 "check: the archive's development aps-environment fails" "$here/check-ipa-entitlements.sh" "$app"

# What export produces: the app re-signed, with and without the entitlements.
entitlements "$tmp/prod.entitlements" production applinks:docs.jarvisautomation.dev
codesign --force --sign - --entitlements "$tmp/prod.entitlements" "$app" 2>/dev/null
expect 0 "check: production + associated-domains passes (.app)" "$here/check-ipa-entitlements.sh" "$app"
ipa "$app" "$tmp/good.ipa"
expect 0 "check: production + associated-domains passes (.ipa)" "$here/check-ipa-entitlements.sh" "$tmp/good.ipa"
entitlements "$tmp/nodomains.entitlements" production ""
codesign --force --sign - --entitlements "$tmp/nodomains.entitlements" "$app" 2>/dev/null
expect 1 "check: associated-domains missing fails" "$here/check-ipa-entitlements.sh" "$app"
codesign --force --sign - "$app" 2>/dev/null # the export before this fix: no entitlements at all
ipa "$app" "$tmp/bad.ipa"
expect 1 "check: an app signed without its entitlements fails (.ipa)" "$here/check-ipa-entitlements.sh" "$tmp/bad.ipa"
for want in "aps-environment is 'missing'" "associated-domains is missing"; do
  if grep -q "$want" "$tmp/out"; then pass "check: it says $want"; else fail "check: it says $want"; sed 's/^/     /' "$tmp/out"; fi
done
expect 1 "check: a path with no app fails" "$here/check-ipa-entitlements.sh" "$tmp/out"

((failed)) && { echo "Some tests failed."; exit 1; }
echo "All tests passed."
