#!/usr/bin/env bash
# Restore the original production handoff from the demo-production-assets branch into assets/original/.
# It uses the branch's own checksum-verified restore script, so nothing leaves this machine.
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
repo="$(git -C "$here" rev-parse --show-toplevel)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -C "$repo" fetch --quiet origin demo-production-assets
git -C "$repo" archive FETCH_HEAD video-production | tar -x -C "$work"
python3 -I "$work/video-production/restore_assets.py"
rm -rf "$here/assets/original/restored"
mv "$work/video-production/restored" "$here/assets/original/restored"
mkdir -p "$here/assets/audio"
cp "$here/assets/original/restored/production-assets/replica-temp-voiceover.wav" "$here/assets/audio/replica-temp-voiceover.wav"
echo "Originals restored to assets/original/restored"
