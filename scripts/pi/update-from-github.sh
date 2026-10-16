#!/usr/bin/env bash
# Run ON Raspberry: one command to fetch the locally-built release from GitHub.
set -Eeuo pipefail
BASE="$HOME/carusel-mvp"
SOURCE="$BASE/source"
RELEASES="$BASE/releases"
CURRENT="$BASE/current"
URL="git@github.com:grigoscope/carusel_mvp.git"

[[ -f "$HOME/.config/systemd/user/carusel.service" ]] || {
  echo "First run the one-time Raspberry bootstrap" >&2; exit 1;
}
mkdir -p "$BASE" "$RELEASES"
if [[ ! -d "$SOURCE/.git" ]]; then
  echo "Cloning private repository (GitHub read-only deploy key required)..."
  git clone --quiet --no-checkout --single-branch --branch deploy/raspberry "$URL" "$SOURCE"
fi
git -C "$SOURCE" fetch --quiet origin refs/heads/deploy/raspberry
SHA="$(git -C "$SOURCE" rev-parse FETCH_HEAD)"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid commit SHA" >&2; exit 1; }
RELEASE="$RELEASES/$SHA"

if [[ -d "$RELEASE" && ! -f "$RELEASE/.ready" ]]; then
  echo "Incomplete release directory detected: $RELEASE (manual inspection needed)" >&2
  exit 1
fi
if [[ ! -d "$RELEASE" ]]; then
  STAGING="$(mktemp -d "$RELEASES/.staging.XXXXXXXX")"
  trap 'rm -rf "$STAGING"' EXIT
  git -C "$SOURCE" archive "$SHA" | tar -xf - -C "$STAGING"
  [[ -f "$STAGING/backend/requirements.txt" && -f "$STAGING/frontend/dist/index.html" ]] || {
    echo "Incomplete release bundle" >&2; exit 1;
  }
  # Build the venv at its FINAL path; relocating a venv after pip install is unsafe.
  mv "$STAGING" "$RELEASE"
  trap 'if [[ -d "$RELEASE" && ! -f "$RELEASE/.ready" ]]; then rm -rf "$RELEASE"; fi' EXIT
  python3 -m venv "$RELEASE/.venv"
  "$RELEASE/.venv/bin/python" -m pip install --disable-pip-version-check -r "$RELEASE/backend/requirements.txt"
  touch "$RELEASE/.ready"
  trap - EXIT
fi

PREVIOUS=""
if [[ -L "$CURRENT" ]]; then
  PREVIOUS="$(readlink "$CURRENT")"
elif [[ -e "$CURRENT" ]]; then
  echo "Refusing to overwrite non-symlink $CURRENT" >&2; exit 1;
fi
if [[ "$PREVIOUS" != "$RELEASE" ]]; then
  ln -sfn "$RELEASE" "$BASE/.current-next"
  mv -Tf "$BASE/.current-next" "$CURRENT"
fi

if systemctl --user restart carusel.service; then
  for attempt in {1..20}; do
    if curl -fsS --max-time 2 http://127.0.0.1:18787/api/v1/health 2>/dev/null | grep -q '"status":"ok"'; then
      if curl -fsS --max-time 2 http://127.0.0.1:18787/ 2>/dev/null | grep -q 'id="root"'; then
        echo "Carusel is healthy. Deployed $SHA"
        echo "Source: $(cat "$RELEASE/release/source-sha")"
        exit 0
      fi
    fi
    sleep 1
  done
fi

echo "Failed health check. Rolling back..." >&2
if [[ -n "$PREVIOUS" ]]; then
  ln -sfn "$PREVIOUS" "$BASE/.current-rollback"
  mv -Tf "$BASE/.current-rollback" "$CURRENT"
  systemctl --user restart carusel.service || true
else
  rm -f "$CURRENT"
  systemctl --user stop carusel.service || true
fi
exit 1
