#!/usr/bin/env bash
# Executed via ssh from deploy-pi.sh after files are uploaded.
set -Eeuo pipefail

RELEASE_ID="${1:?Usage: activate-release.sh RELEASE_ID}"
if [[ ! "${RELEASE_ID}" =~ ^[a-zA-Z0-9._-]+$ ]]; then
  echo "Invalid release identifier" >&2
  exit 2
fi

BASE="${HOME}/carusel-mvp"
RELEASE="${BASE}/releases/${RELEASE_ID}"
CURRENT="${BASE}/current"

[[ -f "${RELEASE}/backend/requirements.txt" ]] || { echo "Missing backend requirements" >&2; exit 1; }
[[ -f "${RELEASE}/frontend/dist/index.html" ]] || { echo "Missing frontend build" >&2; exit 1; }
[[ -f "${HOME}/.config/systemd/user/carusel.service" ]] || {
  echo "Run scripts/pi/bootstrap.sh on this Pi once before deploying" >&2
  exit 1
}

echo "Preparing Python runtime for release ${RELEASE_ID}"
python3 -m venv "${RELEASE}/.venv"
"${RELEASE}/.venv/bin/python" -m pip install --disable-pip-version-check -r "${RELEASE}/backend/requirements.txt"

PREVIOUS=""
if [[ -L "${CURRENT}" ]]; then
  PREVIOUS="$(readlink "${CURRENT}")"
elif [[ -e "${CURRENT}" ]]; then
  echo "Refusing to overwrite a non-symlink: ${CURRENT}" >&2
  exit 1
fi

ln -sfn "${RELEASE}" "${BASE}/.current-next"
mv -Tf "${BASE}/.current-next" "${CURRENT}"
echo "Restarting Carusel user service"
if systemctl --user restart carusel.service; then
  for attempt in {1..20}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:18787/api/v1/health" 2>/dev/null | grep -q '"status":"ok"'; then
      echo "Deployment successful: ${RELEASE_ID}"
      exit 0
    fi
    sleep 1
  done
fi

echo "Health check failed. Rolling back." >&2
if [[ -n "${PREVIOUS}" ]]; then
  ln -sfn "${PREVIOUS}" "${BASE}/.current-rollback"
  mv -Tf "${BASE}/.current-rollback" "${CURRENT}"
else
  rm -f "${CURRENT}"
fi
systemctl --user restart carusel.service || true
exit 1
