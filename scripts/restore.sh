#!/usr/bin/env bash
# Restores a backup:  sudo bash scripts/restore.sh /path/to/hygieneiq-....tar.gz
set -euo pipefail
file=$(realpath "${1:?Give the backup file}")
. "$(dirname "$0")/lib.sh"; load_env
has() { command -v systemctl >/dev/null && systemctl list-unit-files 2>/dev/null | grep -q '^hygieneiq\.service'; }
if has; then systemctl stop hygieneiq hygieneiq-vision; fi
cd "$ROOT/apps/web"; rc=0; npx tsx src/server/backup-cli.ts restore "$file" || rc=$?
[ $rc = 0 ] && npx prisma migrate deploy >/dev/null
if has; then chown -R hygieneiq "$DATA_DIR"; systemctl start hygieneiq hygieneiq-vision; fi
exit $rc
