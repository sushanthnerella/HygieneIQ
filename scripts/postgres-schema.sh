#!/usr/bin/env bash
# For Postgres: writes apps/web/prisma/postgres/schema.prisma, creates or updates the tables and the append-only rules.
#   DATABASE_URL=postgresql://... bash scripts/postgres-schema.sh
#   --client-only   only prepare the app's database code (while building)      --tables-only   only the tables (while starting)
# It stops, changing nothing, if an update would throw data away.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cd "$ROOT/apps/web"
S=prisma/postgres/schema.prisma P=node_modules/.bin/prisma
if [ "${1:-}" != --tables-only ]; then mkdir -p prisma/postgres; sed 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma > $S; fi
if [ "${1:-}" != --client-only ]; then
[[ "${DATABASE_URL:-}" == postgres* ]] || die "Set DATABASE_URL to a postgresql:// address"
$P db push --schema $S --skip-generate
$P db execute --schema $S --stdin <<'SQL'
CREATE OR REPLACE FUNCTION hiq_append_only() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_append_only ON "AuditLog";
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION hiq_append_only();
DROP TRIGGER IF EXISTS bill_no_delete ON "Bill";
CREATE TRIGGER bill_no_delete BEFORE DELETE ON "Bill" FOR EACH ROW EXECUTE FUNCTION hiq_append_only();
SQL
fi
if [ "${1:-}" != --tables-only ]; then $P generate --schema $S; fi
say "Postgres is ready. To go back to SQLite, run: pnpm --filter web db:generate"
