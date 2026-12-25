#!/usr/bin/env bash
# Looks after a server made by install-cloud.sh. Run with sudo.
#   add-restaurant "<name>" "<owner>" <mobile> [--sample]   creates it and shows the owner's first login code
#   login-code <mobile>      a new 10-minute code, for an owner who is locked out
#   reset-password <email>   a new password, for an owner who lost both the password and the recovery code
#   platform-admin <mobile> "<name>"   lets someone from your team open /platform
#   backup                   back up now (also runs every night at 2 AM, keeps 14)
#   restore <file>           replace all data with a backup; the old data is moved aside
#   update                   back up, get the new version, rebuild, restart; goes back if it does not start
#   status | logs
set -euo pipefail
. "$(dirname "$0")/lib.sh"; cd "$ROOT"
[ -f .env ] || die "This server is not set up yet. Run scripts/install-cloud.sh first."
tool() { docker compose exec -T web node_modules/.bin/tsx "src/server/$1.ts" "${@:2}"; }
g() { git -c "safe.directory=$ROOT" "$@"; }
many() { grep -q '^DB_PROVIDER=postgresql' .env; }
up() { docker compose up -d --remove-orphans --wait --wait-timeout 180; }
# With several servers the data is in Postgres and the photos are in data/files. Both go into one file, like the SQLite backup.
backup() {
  if ! many; then tool backup-cli create; return; fi
  local w; w=$(mktemp -d); mkdir -p data/backups data/files
  docker compose exec -T postgres pg_dump -U hygieneiq -Fc hygieneiq > "$w/postgres.dump"
  tar -czf "data/backups/hygieneiq-$(date +%Y%m%d-%H%M%S).tar.gz" -C "$w" postgres.dump -C "$ROOT/data" files
  chmod 600 data/backups/*.tar.gz; rm -rf "$w"
  ls -1t data/backups/*.tar.gz | tail -n +15 | xargs -r rm -f
}
restore_many() {
  local w; w=$(mktemp -d); tar -xzf "$1" -C "$w" --no-same-owner; [ -f "$w/postgres.dump" ] || die "This backup is not from a server with Postgres"
  docker compose stop web >/dev/null 2>&1
  docker compose exec -T postgres pg_restore -U hygieneiq -d hygieneiq --clean --if-exists --single-transaction < "$w/postgres.dump" || { docker compose up -d >/dev/null 2>&1; die "The restore failed and nothing was changed."; }
  [ -d data/files ] && mv data/files "data/files.before-restore-$(date +%s)"
  mv "$w/files" data/files; chown -R 1000:1000 data/files; rm -rf "$w"
  docker compose exec -T redis redis-cli FLUSHALL >/dev/null; up; echo "Restored."
}
cmd=${1:-}; shift || true
case $cmd in
  add-restaurant) [ $# -ge 3 ] || die 'Use: add-restaurant "<name>" "<owner>" <mobile>'; tool portability-cli create "$@"; tool portability-cli login-code "$3"
    echo "The owner opens $(sed -n 's/^PUBLIC_URL=//p' .env)/login, enters this number and the code, then sets an email and password under Settings.";;
  login-code) tool portability-cli login-code "${1:?Give the mobile number}";;
  platform-admin) tool portability-cli platform-admin "${1:?Give the mobile number}" "${2:?Give the name}"; tool portability-cli login-code "$1";;
  reset-password) tool portability-cli reset-password "${1:?Give the email}";;
  backup) backup; ls -1t data/backups/*.tar.gz | head -1;;
  restore) f=$(realpath "${1:?Give the backup file}"); [ -f "$f" ] || die "No such file: $f"
    if many; then restore_many "$f"; exit; fi
    docker compose stop web >/dev/null 2>&1; trap 'docker compose up -d >/dev/null 2>&1' EXIT
    docker compose run --rm --no-deps -T -v "$f:/restore.tar.gz:ro" --entrypoint node_modules/.bin/tsx web src/server/backup-cli.ts restore /restore.tar.gz; trap - EXIT; up; echo "Restored.";;
  update) backup; old=$(g rev-parse HEAD); g pull --ff-only
    if ! { docker compose build && up; }; then g reset --quiet --keep "$old"; docker compose build && up; die "The new version did not start, so the previous one is running again. Your data was backed up before the update."; fi
    docker image prune -f >/dev/null; say "Updated to $(g log -1 --format='%h %s')";;
  status) docker compose ps; curl -fsS -m 5 "$(sed -n 's/^PUBLIC_URL=//p' .env)/api/health" $(grep -q '^SITE_ADDRESS=localhost' .env && echo -k); echo; ls -1t data/backups/*.tar.gz 2>/dev/null | head -3; df -h . | tail -1;;
  logs) docker compose logs --tail 200 -f "$@";;
  *) sed -n '2,12s/^# \{0,1\}//p' "$0"; exit 1;;
esac
