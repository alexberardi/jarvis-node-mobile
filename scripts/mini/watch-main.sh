#!/usr/bin/env bash
# Runs every few minutes on the Mac mini (launchd: io.jarvis.node-mobile-ios.plist). When main has a
# commit it hasn't built and GitHub CI's type check and tests passed on it, it builds that commit with
# ios-testflight.sh and posts the result to the commit as the "iOS TestFlight (Mac mini)" status.
# Only main runs here, so pull requests (forks included) never run code on the mini.
# Install: see "Deployment" in CLAUDE.md.
set -uo pipefail
repo=alexberardi/jarvis-node-mobile
home=~/.jarvis-ios-build # state, logs and the checkout live here
src=$home/src
mkdir -p "$home/logs"
find "$home" -maxdepth 1 -name lock -mmin +120 -exec rmdir {} + # left by a reboot mid-build
mkdir "$home/lock" 2>/dev/null || exit 0 # a build is already running
trap 'rmdir "$home/lock"' EXIT

sha=$(git ls-remote "https://github.com/$repo" refs/heads/main | cut -f1)
[[ -n $sha && $sha != "$(cat "$home/last" 2>/dev/null)" ]] || exit 0

# A re-run's latest attempt counts.
# shortcut: waits for these two job names; rename them in ci.yml and this must follow, or main never builds.
ci=$(gh api "repos/$repo/commits/$sha/check-runs" \
  -q '[.check_runs | group_by(.name)[] | max_by(.started_at)
        | select(.name == "Tests" or .name == "Lint & Type Check") | .conclusion // "pending"] | join(",")') || exit 0
status() { gh api "repos/$repo/statuses/$sha" -f state="$1" -f context="iOS TestFlight (Mac mini)" -f description="$2" >/dev/null; }
case $ci in
  success,success) ;;
  *failure*|*cancelled*|*timed_out*) echo "$sha" > "$home/last"; status failure "Skipped: CI failed"; exit 0 ;;
  *) exit 0 ;; # not finished yet: look again next time
esac

echo "$sha" > "$home/last" # a failed build isn't retried; the next merge builds again
status pending "Building on the Mac mini"
[[ -d $src/.git ]] || git clone -q "https://github.com/$repo" "$src"
git -C "$src" fetch -q origin main && git -C "$src" checkout -qf "$sha" && git -C "$src" clean -qffdx -e node_modules
log=$home/logs/$(date +%Y%m%d-%H%M)-${sha:0:7}.log
ls -t "$home"/logs/*.log 2>/dev/null | tail -n +30 | xargs rm -f # keep the last 30 logs
set -a; . ~/.jarvis-asc/env; set +a
if nice -n 10 "$src/scripts/mini/ios-testflight.sh" > "$log" 2>&1; then
  status success "Uploaded to TestFlight"
else
  status failure "Build failed: see $(basename "$log") on the mini"
fi
