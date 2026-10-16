#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
git -C "${ROOT}" config --local core.hooksPath .githooks
echo "Local pre-push hook installed: backend tests and frontend build must pass before git push."
