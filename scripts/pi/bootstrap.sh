#!/usr/bin/env bash
# Run once ON THE RASPBERRY PI as the intended SSH/deployment user.
set -Eeuo pipefail

BASE="${HOME}/carusel-mvp"
UNIT_DIR="${HOME}/.config/systemd/user"
UNIT_FILE="${UNIT_DIR}/carusel.service"

if ! command -v sudo >/dev/null 2>&1; then
  echo "sudo is required for the one-time setup" >&2
  exit 1
fi

sudo apt-get update
sudo apt-get install -y python3 python3-venv python3-pip rsync curl
python3 -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11+ required"'

# A user service remains alive even after the SSH session ends.
sudo loginctl enable-linger "${USER}"

mkdir -p "${BASE}/releases" "${UNIT_DIR}"

cat > "${UNIT_FILE}" <<EOF
[Unit]
Description=Carusel MVP staging server

[Service]
Type=simple
WorkingDirectory=${BASE}/current
ExecStart=${BASE}/current/.venv/bin/python -m uvicorn app.main:app --app-dir ${BASE}/current/backend --host 127.0.0.1 --port 18787
Environment=CARUSEL_ENV=production
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable carusel.service

echo "Raspberry Pi is prepared. Next, run scripts/deploy-pi.sh from your laptop."
echo "Service listens only on 127.0.0.1:18787 (never on the public network)."
