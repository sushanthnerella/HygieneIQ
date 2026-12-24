#!/usr/bin/env bash
# For a hosted Postgres database: writes apps/web/prisma/postgres/schema.prisma, creates the tables and the append-only rules.
#   DATABASE_URL=postgresql://... bash scripts/postgres-schema.sh
# Then build and start the app with the same DATABASE_URL.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
[[ "${DATABASE_URL:-}" == postgres* ]] || die "Set DATABASE_URL to a postgresql:// address"
cd "$ROOT/apps/web"; mkdir -p prisma/postgres
sed 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma > prisma/postgres/schema.prisma
npx prisma db push --schema prisma/postgres/schema.prisma --skip-generate
npx prisma db execute --schema prisma/postgres/schema.prisma --stdin <<'SQL'
CREATE OR REPLACE FUNCTION hiq_append_only() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_append_only ON "AuditLog";
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION hiq_append_only();
DROP TRIGGER IF EXISTS bill_no_delete ON "Bill";
CREATE TRIGGER bill_no_delete BEFORE DELETE ON "Bill" FOR EACH ROW EXECUTE FUNCTION hiq_append_only();
SQL
npx prisma generate --schema prisma/postgres/schema.prisma
say "Postgres is ready. To go back to SQLite, run: pnpm --filter web db:generate"
