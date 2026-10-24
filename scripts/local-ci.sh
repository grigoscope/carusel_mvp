#!/usr/bin/env bash
# Run all project checks on the developer's computer, not GitHub Actions.
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON_BIN="${PYTHON_BIN:-python3}"

if ! command -v "${PYTHON_BIN}" >/dev/null 2>&1; then
  echo "Python 3 is required" >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js and npm are required" >&2
  exit 1
fi

echo "==> Checking deployment scripts syntax"
while IFS= read -r -d '' file; do
  bash -n "${file}"
done < <(find "${ROOT}/scripts" "${ROOT}/.githooks" -type f \( -name '*.sh' -o -name 'pre-push' \) -print0)
sh -n "${ROOT}/scripts/deploy/entrypoint.sh"

echo "==> Testing staging smoke and image packaging contracts"
"${PYTHON_BIN}" -m unittest discover -s "${ROOT}/scripts/tests" -p 'test_*.py'

echo "==> Python dependencies / backend tests"
if [[ ! -x "${ROOT}/backend/.venv/bin/python" ]]; then
  "${PYTHON_BIN}" -m venv "${ROOT}/backend/.venv"
fi
"${ROOT}/backend/.venv/bin/python" -m pip install --disable-pip-version-check -r "${ROOT}/backend/requirements-dev.txt"
(
  cd "${ROOT}/backend"
  .venv/bin/python -m pytest -q
)

echo "==> Frontend dependencies / TypeScript / production build"
(
  cd "${ROOT}/frontend"
  if [[ -f package-lock.json ]]; then
    npm ci --no-audit --no-fund
  else
    echo "Note: package-lock.json is not committed yet; npm install will resolve packages."
    npm install --no-audit --no-fund
  fi
  npm run test:export
  npm run test:themes
  npm run test:platforms
  npm run test:images
  npm run test:projects
  npm run test:lifecycle
  npm run test:backup
  npm run test:richtext
  npm run test:history
  npm run test:composer
  npm run test:slide-strip
  npm run test:ai
  npm run test:voice
  npm run test:cloud
  npm run test:cloud-save
  npm run test:auth-links
  npm run test:premium
  npm run build
)

echo "==> All local CI checks passed"
