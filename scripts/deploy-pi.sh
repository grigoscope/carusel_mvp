#!/usr/bin/env bash
# Build and test locally, then upload the already-built frontend via SSH.
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${PI_SSH_TARGET:?Set PI_SSH_TARGET, for example pi@raspberrypi.local}"
PORT="${PI_SSH_PORT:-22}"

if [[ ! "${PORT}" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "PI_SSH_PORT must be a valid TCP port" >&2
  exit 2
fi
for command in git rsync ssh; do
  command -v "${command}" >/dev/null || { echo "Missing dependency: ${command}" >&2; exit 1; }
done

echo "==> Running local CI (no GitHub Actions)"
"${ROOT}/scripts/local-ci.sh"

REVISION="$(git -C "${ROOT}" rev-parse --short=12 HEAD 2>/dev/null || echo manual)"
RELEASE_ID="$(date -u +%Y%m%d%H%M%S)-${REVISION}-${RANDOM}"
STAGING="$(mktemp -d)"
trap 'rm -rf "${STAGING}"' EXIT

mkdir -p "${STAGING}/backend/app" "${STAGING}/frontend/dist"
rsync -a --exclude='__pycache__' --exclude='*.pyc' "${ROOT}/backend/app/" "${STAGING}/backend/app/"
cp "${ROOT}/backend/requirements.txt" "${STAGING}/backend/requirements.txt"
rsync -a "${ROOT}/frontend/dist/" "${STAGING}/frontend/dist/"

SSH=(ssh -p "${PORT}" -o BatchMode=yes -o ConnectTimeout=12)
echo "==> Uploading release ${RELEASE_ID} to ${TARGET}"
"${SSH[@]}" "${TARGET}" "mkdir -p ~/carusel-mvp/releases/${RELEASE_ID}"
rsync -az --delete -e "ssh -p ${PORT} -o BatchMode=yes" "${STAGING}/" "${TARGET}:carusel-mvp/releases/${RELEASE_ID}/"

echo "==> Activating and running health check"
"${SSH[@]}" "${TARGET}" "bash -s -- '${RELEASE_ID}'" < "${ROOT}/scripts/pi/activate-release.sh"
echo "==> Deployment complete. Check the configured Cloudflare/ngrok hostname."
