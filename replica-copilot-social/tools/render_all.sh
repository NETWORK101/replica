#!/usr/bin/env bash
# Renders each clip in slots.json to deliver/clips/<id>.mp4. Usage: tools/render_all.sh [id ...]
# Carries on past a failed clip, then lists the failures and exits 1.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p deliver/clips
clips=$(python3 - "$@" <<'PY'
import json, sys
want = sys.argv[1:]
clips = json.load(open("slots.json"))["clips"]
unknown = sorted(set(want) - {c["id"] for c in clips})
if unknown:
    sys.exit("Not in slots.json: " + ", ".join(unknown))
for c in clips:
    if not want or c["id"] in want:
        print(c["id"], c["start"], c["end"])
PY
)
log=$(mktemp)
trap 'rm -f "$log"' EXIT
failed=()
while read -r id start end; do
  echo "== $id ($start-$end)"
  if npx --yes hyperframes@0.9.107 render --start "$start" --end "$end" -q delivery -o "deliver/clips/$id.mp4" </dev/null >"$log" 2>&1; then
    grep -E "rendered in|rror" "$log" || true
  else
    tail -n 20 "$log" >&2
    failed+=("$id")
  fi
done <<<"$clips"
if ((${#failed[@]})); then
  echo "Failed to render: ${failed[*]}" >&2
  exit 1
fi
