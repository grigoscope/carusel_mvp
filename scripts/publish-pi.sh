#!/usr/bin/env bash
# Run on the laptop: local tests + build, then push a ready-to-run release.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BRANCH="deploy/raspberry"
for tool in git rsync npm; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool" >&2; exit 1; }
done
[[ "$(git -C "$ROOT" branch --show-current)" == "main" ]] || { echo "Switch to main first" >&2; exit 1; }
[[ -z "$(git -C "$ROOT" status --porcelain)" ]] || { echo "Commit your changes first" >&2; exit 1; }
git -C "$ROOT" fetch --quiet origin refs/heads/main:refs/remotes/origin/main
[[ "$(git -C "$ROOT" rev-parse HEAD)" == "$(git -C "$ROOT" rev-parse origin/main)" ]] || {
  echo "Local main must exactly match origin/main" >&2; exit 1;
}

echo "Running all tests and building React on this laptop..."
bash "$ROOT/scripts/local-ci.sh"

TMP="$(mktemp -d)"
WORK="$TMP/tree"
cleanup() {
  git -C "$ROOT" worktree remove --force "$WORK" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

if git -C "$ROOT" ls-remote --exit-code --heads origin "$BRANCH" >/dev/null; then
  git -C "$ROOT" fetch --quiet origin "refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  git -C "$ROOT" worktree add --detach "$WORK" "origin/$BRANCH" >/dev/null
else
  git -C "$ROOT" worktree add --detach "$WORK" HEAD >/dev/null
fi
# Publish only deployable, locally-tested files; never merge this branch into main.
git -C "$WORK" rm -qr --ignore-unmatch .
mkdir -p "$WORK/backend/app" "$WORK/frontend/dist" "$WORK/release"
rsync -a --exclude='__pycache__/' --exclude='*.pyc' "$ROOT/backend/app/" "$WORK/backend/app/"
cp "$ROOT/backend/requirements.txt" "$WORK/backend/requirements.txt"
rsync -a "$ROOT/frontend/dist/" "$WORK/frontend/dist/"
git -C "$ROOT" rev-parse HEAD > "$WORK/release/source-sha"
git -C "$WORK" add -f backend frontend/dist release
if git -C "$WORK" diff --cached --quiet; then
  echo "Release already published, nothing new to push."
  exit 0
fi
REV="$(git -C "$ROOT" rev-parse --short=12 HEAD)"
git -C "$WORK" commit -m "release(pi): tested bundle for $REV" >/dev/null
git -C "$WORK" push origin "HEAD:refs/heads/$BRANCH"
echo "Published $REV. Update on Raspberry with: ~/bin/carusel-update"
