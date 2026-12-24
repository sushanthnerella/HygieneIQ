#!/usr/bin/env bash
# Backs up the database and all files:  bash scripts/backup.sh [folder]     (also runs by itself every night)
set -euo pipefail
. "$(dirname "$0")/lib.sh"; load_env; out=${1:+$(realpath -m "$1")}
cd "$ROOT/apps/web" && npx tsx src/server/backup-cli.ts create ${out:+"$out"}
