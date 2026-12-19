#!/usr/bin/env bash
# Ad-hoc signs the bundles of an unsigned .xcarchive with the entitlements files their targets declare.
# ios-testflight.sh archives with CODE_SIGNING_ALLOWED=NO (no keychain, certificate or registered devices on
# the mini), which leaves the archived app with no entitlements, and -exportArchive signs with only what the
# archived app declares: push (aps-environment) and universal links were dropped. An ad-hoc signature needs
# none of those either; export re-signs everything for the App Store and keeps these entitlements.
# Usage: sign-archive-entitlements.sh <app.xcarchive> <ios/App.xcodeproj>
set -euo pipefail
archive=${1:?usage: sign-archive-entitlements.sh <app.xcarchive> <App.xcodeproj>}
project=${2:?usage: sign-archive-entitlements.sh <app.xcarchive> <App.xcodeproj>}
srcroot=$(dirname "$project")

# product name (JarvisAutomation.app, JarvisControl.appex) -> its Release CODE_SIGN_ENTITLEMENTS, if any
targets=$(plutil -convert json -o - "$project/project.pbxproj" | jq -r '.objects as $o | $o[]
  | select(.isa == "PBXNativeTarget") | ($o[.productReference].path) as $product
  | $o[.buildConfigurationList].buildConfigurations[] | $o[.] | select(.name == "Release")
  | [$product, .buildSettings.CODE_SIGN_ENTITLEMENTS // ""] | @tsv')
entitlements_of() { awk -F'\t' -v p="$1" '$1 == p { print $2; exit }' <<<"$targets"; }

# Inside out: a bundle's nested code is signed before the bundle itself.
sign_bundle() {
  local bundle=$1 code ent
  if [[ -d $bundle/Frameworks ]]; then
    for code in "$bundle"/Frameworks/*.framework "$bundle"/Frameworks/*.dylib; do
      [[ -e $code ]] && codesign --force --sign - --timestamp=none "$code"
    done
  fi
  ent=$(entitlements_of "$(basename "$bundle")")
  if [[ -n $ent ]]; then
    echo "Signing $(basename "$bundle") with $ent"
    codesign --force --sign - --timestamp=none --entitlements "$srcroot/$ent" "$bundle"
  else
    echo "Signing $(basename "$bundle") (it declares no entitlements)"
    codesign --force --sign - --timestamp=none "$bundle"
  fi
}

apps=("$archive"/Products/Applications/*.app)
app=${apps[0]}
[[ -d $app ]] || { echo "No app in $archive." >&2; exit 1; }
for appex in "$app"/PlugIns/*.appex; do
  [[ -d $appex ]] && sign_bundle "$appex"
done
sign_bundle "$app"
