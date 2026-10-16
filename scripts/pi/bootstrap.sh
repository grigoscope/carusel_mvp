#!/usr/bin/env bash
# One-time Raspberry setup; run as the normal SSH user, not root.
set -Eeuo pipefail
BASE="$HOME/carusel-mvp"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT_FILE="$UNIT_DIR/carusel.service"
[[ "$EUID" -ne 0 ]] || { echo "Do not run with sudo" >&2; exit 1; }
command -v sudo >/dev/null || { echo "sudo required for initial setup" >&2; exit 1; }

sudo apt-get update
sudo apt-get install -y git curl python3 python3-pip python3-venv
python3 -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11+ required"'
sudo loginctl enable-linger "$USER"
mkdir -p "$BASE/releases" "$UNIT_DIR" "$HOME/bin"
[[ -f "$HOME/update-from-github.sh" ]] || { echo "Upload update-from-github.sh first" >&2; exit 1; }
install -m 755 "$HOME/update-from-github.sh" "$HOME/bin/carusel-update"

cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Carusel MVP staging server
After=network.target

[Service]
Type=simple
WorkingDirectory=$BASE/current
ExecStart=$BASE/current/.venv/bin/python -m uvicorn app.main:app --app-dir $BASE/current/backend --host 127.0.0.1 --port 18787 --workers 1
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
echo "Bootstrap complete. Add a GitHub read-only deploy key and run ~/bin/carusel-update."
