#!/usr/bin/env bash
# Push the whole store listing from _content.py and assets/store/: What's New, App Store text,
# review notes and age rating, framed screenshots, and the Play listing and images.
#
#   scripts/store/publish.sh                    # dry run: what each script would push
#   scripts/store/publish.sh --apply            # push to App Store Connect and Play
#   scripts/store/publish.sh --apply --track internal   # Play notes on another track (default alpha)
#
# Needs the store env (set -a; . ~/.config/jarvis-store.env) and the keys it names; run where
# they are (the MBP). App Store Connect still needs, by hand: the new version created (the
# scripts only edit one in Prepare for Submission), its build picked, App Privacy, and Submit.
set -euo pipefail
cd "$(dirname "$0")"

apply="" track=alpha
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) apply=--apply ;;
    --track) track=$2; shift ;;
    *) echo "usage: $0 [--apply] [--track TRACK]" >&2; exit 2 ;;
  esac
  shift
done

# shellcheck disable=SC2086 # $apply is empty or one word
run() { echo; echo "== $*"; python3 "$@" $apply; }

run push_release_notes.py --track "$track"
run push_asc.py
run push_asc_screenshots.py --style framed
run push_play.py
run push_play_images.py --style framed
echo; if [ -n "$apply" ]; then echo "publish: pushed."; else echo "publish: dry run; add --apply to push."; fi
