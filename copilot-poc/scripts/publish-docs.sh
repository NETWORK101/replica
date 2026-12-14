#!/usr/bin/env bash
# Publish docs-site/ to GitHub Pages at https://agentsandhumans-ai.github.io/replica/copilot/
# It adds or replaces only the copilot/ folder on the gh-pages branch, leaving the Storybook there untouched.
# Run from a checkout of NETWORK101/replica: copilot-poc/scripts/publish-docs.sh
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(git -C "$here" rev-parse --show-toplevel)"
remote="${REMOTE:-origin}"
work="$(mktemp -d)"
trap 'git -C "$repo" worktree remove --force "$work" >/dev/null 2>&1 || true' EXIT
git -C "$repo" fetch -q "$remote" gh-pages
git -C "$repo" worktree add -q --detach "$work" "$remote/gh-pages"
rm -rf "$work/copilot" && mkdir -p "$work/copilot"
cp -R "$here/docs-site/." "$work/copilot/"
git -C "$work" add copilot
if git -C "$work" diff --cached --quiet; then echo "Docs already up to date."; exit 0; fi
git -C "$work" commit -q -m "docs: publish Replica Copilot documentation"
git -C "$work" push -q "$remote" HEAD:gh-pages
echo "Published: https://agentsandhumans-ai.github.io/replica/copilot/"
