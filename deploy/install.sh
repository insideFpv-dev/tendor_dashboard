#!/usr/bin/env bash
# One-time setup on the office PC, so the app runs as a service (starts on boot, restarts if it
# crashes) and the deploy script may restart it without a password.
#   sudo bash ~/tender-system/deploy/install.sh devm
set -euo pipefail

USER_NAME="${1:-${SUDO_USER:-}}"
[ "$(id -u)" = "0" ] || { echo "Run with sudo."; exit 1; }
[ -n "$USER_NAME" ] && id "$USER_NAME" >/dev/null 2>&1 || { echo "Usage: sudo bash install.sh <linux user>"; exit 1; }
HOME_DIR="$(getent passwd "$USER_NAME" | cut -d: -f6)"
APP_DIR="${TENDER_DIR:-$HOME_DIR/tender-system}"
[ -d "$APP_DIR/backend" ] && [ -d "$APP_DIR/frontend" ] || { echo "No app at $APP_DIR"; exit 1; }

# Where node and npm are for that user (works with nvm too)
NODE_BIN="$(sudo -u "$USER_NAME" -i bash -ic 'command -v node' 2>/dev/null | tail -1)"
[ -x "$NODE_BIN" ] || { echo "Can't find node for $USER_NAME. Is Node installed?"; exit 1; }
NODE_DIR="$(dirname "$NODE_BIN")"
SYSTEMCTL="$(command -v systemctl)"
echo "User: $USER_NAME  App: $APP_DIR  Node: $NODE_BIN"

unit() { # name, folder, npm script, description
  cat >"/etc/systemd/system/$1.service" <<EOF
[Unit]
Description=$4
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$APP_DIR/$2
Environment=PATH=$NODE_DIR:/usr/local/bin:/usr/bin:/bin
Environment=NODE_ENV=production
ExecStart=$NODE_DIR/npm run $3
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
}
unit tender-backend backend start:prod "Tender Dashboard API (port 4010)"
unit tender-frontend frontend start "Tender Dashboard web (port 3010)"

# The deploy script may restart these two services, and nothing else, without a password
SUDOERS=/etc/sudoers.d/tender-deploy
cat >"$SUDOERS" <<EOF
$USER_NAME ALL=(root) NOPASSWD: $SYSTEMCTL restart tender-backend, $SYSTEMCTL restart tender-frontend
EOF
chmod 440 "$SUDOERS"
visudo -cf "$SUDOERS" >/dev/null || { rm -f "$SUDOERS"; echo "sudoers check failed; removed."; exit 1; }

systemctl daemon-reload
systemctl enable tender-backend tender-frontend
echo
echo "Installed. Stop any copy you started by hand (Ctrl+C in its terminal), then:"
echo "  sudo systemctl start tender-backend tender-frontend"
echo "  systemctl status tender-backend tender-frontend --no-pager"
