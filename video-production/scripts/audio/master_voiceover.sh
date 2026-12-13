#!/usr/bin/env bash
# Trim leading and trailing silence and normalize the narration to -16 LUFS (two-pass loudnorm).
# Usage: master_voiceover.sh <in.mp3> <out.mp3>
set -euo pipefail
in="$1"; out="$2"
trim="silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.15,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.3,areverse"
stats=$(ffmpeg -hide_banner -i "$in" -af "$trim,loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
get() { echo "$stats" | python3 -c "import json,sys;print(json.load(sys.stdin)['$1'])"; }
ffmpeg -hide_banner -v error -y -i "$in" -af "$trim,loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(get input_i):measured_TP=$(get input_tp):measured_LRA=$(get input_lra):measured_thresh=$(get input_thresh):offset=$(get target_offset):linear=true" -ar 44100 -b:a 192k "$out"
echo "Mastered $out"
