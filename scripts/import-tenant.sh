#!/usr/bin/env bash
# One command to open an exported restaurant on this machine:  bash scripts/import-tenant.sh restaurant.hiq
set -euo pipefail
file=$(realpath "${1:?Give the path of the .hiq file}")
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
if [ -z "${BUNDLE_PASSPHRASE:-}" ]; then read -rsp 'Passphrase: ' BUNDLE_PASSPHRASE; echo; export BUNDLE_PASSPHRASE; fi
cd apps/web
npx prisma migrate deploy >/dev/null
npx tsx src/server/portability-cli.ts import "$file"
