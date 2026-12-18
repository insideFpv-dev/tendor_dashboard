#!/usr/bin/env bash
# Updates the Tender Dashboard on this PC to the latest main, then builds and restarts it.
# Run by GitHub Actions on every push to main; can also be run by hand:
#   bash ~/tender-system/deploy/deploy.sh
# If the new version fails to build or start, it goes back to the version that was running.
set -Eeuo pipefail

APP_DIR="${TENDER_DIR:-$HOME/tender-system}"
BRANCH="${TENDER_BRANCH:-main}"
BACKEND_URL="http://localhost:4010/api/auth/me" # answers 401 when the API is up
FRONTEND_URL="http://localhost:3010/login"
LOG="$HOME/tender-deploy.log"
LIVE_FILE="$HOME/.tender-deployed" # commit that was last built and started here

say() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
cd "$APP_DIR"
# Everything this script and the commands it runs print goes to the log too (errors included);
# once only (the second stage inherits it)
if [ "${DEPLOY_STAGE:-}" != "build" ]; then exec > >(tee -a "$LOG") 2>&1; fi

# Only one deploy at a time (a manual run and an Actions run can't overlap)
exec 9>"$HOME/.tender-deploy.lock"
flock -n 9 || { say "Another deploy is running. Stopping."; exit 1; }

# ── 1. Get the new code (then start again with the new copy of this script) ──
if [ "${DEPLOY_STAGE:-}" != "build" ]; then
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    say "This PC has changes that aren't committed. Commit or undo them first (git status). Nothing deployed."
    exit 1
  fi
  git checkout -q "$BRANCH"
  # Compare with what is actually running, not with the code on disk: a patch applied by hand
  # on this PC changes the code before the push, and must still be built
  PREV="$(cat "$LIVE_FILE" 2>/dev/null || git rev-parse HEAD)"
  git cat-file -e "$PREV^{commit}" 2>/dev/null || PREV="$(git rev-parse HEAD)"
  # The office internet sometimes drops for a few seconds: try the download up to 6 times
  for try in 1 2 3 4 5 6; do
    git fetch -q origin "$BRANCH" && break
    [ "$try" = 6 ] && { say "GitHub can't be reached (internet down?). Nothing deployed."; exit 1; }
    say "GitHub not reachable (try $try of 6). Trying again in 20 s."
    sleep 20
  done
  if ! git merge -q --ff-only "origin/$BRANCH"; then
    say "This PC has commits that aren't on GitHub, so main can't be updated cleanly. Nothing deployed."
    exit 1
  fi
  NEW="$(git rev-parse HEAD)"
  if [ "$PREV" = "$NEW" ] && [ "${GITHUB_EVENT_NAME:-}" != "workflow_dispatch" ] && [ "${FORCE:-}" != "1" ]; then
    say "${NEW:0:7} is already live. Nothing to do."
    exit 0
  fi
  say "Deploying ${PREV:0:7} → ${NEW:0:7}: $(git log -1 --format=%s)"
  flock -u 9
  DEPLOY_STAGE=build DEPLOY_PREV="$PREV" exec bash "$APP_DIR/deploy/deploy.sh"
fi

PREV="$DEPLOY_PREV"
NEW="$(git rev-parse HEAD)"
# Paths are from the top of the repo (git -C), whatever folder the build step is in
changed() { [ "$PREV" != "$NEW" ] && ! git -C "$APP_DIR" diff --quiet "$PREV" "$NEW" -- "$@"; }

# ── 2. Build ──
# Every step checks itself (|| return 1): during a roll-back `set -e` is off, and a failed
# build must not be reported as working
build() {
  local migrate="$1"
  say "Backend: installing, migrating, building"
  cd "$APP_DIR/backend" || return 1
  if [ ! -d node_modules ] || changed backend/package.json backend/package-lock.json; then npm ci --no-audit --no-fund || return 1; fi
  npx prisma generate || return 1
  if [ "$migrate" = "yes" ]; then
    npx prisma migrate deploy || return 1 # applies only committed migrations; never resets data
    npx prisma db seed || return 1        # safe to run again: one-time changes run once
  fi
  npm run build || return 1

  say "Frontend: installing, building"
  cd "$APP_DIR/frontend" || return 1
  if [ ! -d node_modules ] || changed frontend/package.json frontend/package-lock.json; then npm ci --no-audit --no-fund || return 1; fi
  npm run build || return 1
  cd "$APP_DIR"
}

restart() {
  say "Restarting"
  sudo -n systemctl restart tender-backend || return 1
  sudo -n systemctl restart tender-frontend || return 1
}

# Up = the API answers (any reply below 500) and the login page loads, within 90 seconds
healthy() {
  local b f
  for _ in $(seq 1 45); do
    b="$(curl -s -o /dev/null -w '%{http_code}' "$BACKEND_URL" || true)"
    f="$(curl -s -o /dev/null -w '%{http_code}' "$FRONTEND_URL" || true)"
    if [ "$b" != "000" ] && [ "$b" -lt 500 ] && [ "$f" = "200" ]; then return 0; fi
    sleep 2
  done
  say "Not healthy: backend answered $b, frontend answered $f"
  return 1
}

rollback() {
  trap - ERR
  say "FAILED at: ${1:-health check}. Going back to ${PREV:0:7}."
  git reset -q --hard "$PREV"
  # Database changes from a new migration stay: migrations only add, so the old version still runs
  if build no && restart && healthy; then
    echo "$PREV" >"$LIVE_FILE"
    say "Back on ${PREV:0:7}. Fix the problem and push again."
  else
    say "Could not bring ${PREV:0:7} back up either. Check: journalctl -u tender-backend -u tender-frontend -n 100"
  fi
  exit 1
}

# ── Google service account (Drive folders, Calendar), from the GitHub secret GOOGLE_SERVICE_ACCOUNT_JSON ──
# The key is written outside the code folder (owner-only) and backend/.env points at it.
# Nothing is printed about the key itself. Without the secret, nothing here changes.
set_env() { # set_env KEY VALUE: add or replace one line in backend/.env
  local f="$APP_DIR/backend/.env" tmp
  touch "$f"; tmp="$(mktemp)"
  grep -v "^$1=" "$f" >"$tmp" || true
  printf '%s="%s"\n' "$1" "$2" >>"$tmp"
  cat "$tmp" >"$f"; rm -f "$tmp"
}
install_google_key() {
  [ -n "${GOOGLE_SERVICE_ACCOUNT_JSON:-}" ] || return 0
  local dir="$HOME/.config/tender" key="$HOME/.config/tender/google-sa.json"
  ( umask 077; mkdir -p "$dir"; printf '%s' "$GOOGLE_SERVICE_ACCOUNT_JSON" >"$key.new" )
  if ! node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(!j.client_email||!j.private_key) process.exit(1)' "$key.new" 2>/dev/null; then
    rm -f "$key.new"; say "Google key in the GitHub secret isn't a service account JSON key. Skipped."; return 0
  fi
  mv "$key.new" "$key"; chmod 600 "$key"
  set_env GOOGLE_SERVICE_ACCOUNT_FILE "$key"
  [ -n "${GOOGLE_DRIVE_USER:-}" ] && set_env GOOGLE_DRIVE_USER "$GOOGLE_DRIVE_USER"
  say "Google service account key installed."
}
install_google_key

build yes || rollback "the build (see the lines above)"
restart || rollback "the restart"
healthy || rollback
echo "$NEW" >"$LIVE_FILE"
say "Done: ${NEW:0:7} is live."
