#!/usr/bin/env bash
# Starts Demo Bistro:  bash scripts/demo.sh        (add --reset for a fresh copy)
# Needs Node 22. Python 3 adds the cameras; Ollama, if running, adds the local AI models.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
PORT=${PORT:-3000}; VPORT=${VISION_PORT:-8100}; DATA="$ROOT/data/demo"
curl -sf "http://localhost:$PORT/api/health" >/dev/null 2>&1 && die "Port $PORT is already in use. Try: PORT=3010 VISION_PORT=8110 bash scripts/demo.sh"
[ "${1:-}" = --reset ] && rm -rf "$DATA"
mkdir -p "$DATA"
[ -f "$DATA/secrets" ] || (umask 077; printf 'APP_SECRET=%s\nVISION_SHARED_SECRET=%s\n' "$(rand)" "$(rand)" > "$DATA/secrets")
set -a; . "$DATA/secrets"
DEMO_MODE=1 DEPLOYMENT_MODE=cloud DATABASE_URL="file:$DATA/app.db" DATA_DIR="$DATA" PUBLIC_URL="${PUBLIC_URL:-http://localhost:$PORT}"
AI_PROVIDER=${AI_PROVIDER:-auto} VISION_URL="http://127.0.0.1:$VPORT" WEB_URL="http://127.0.0.1:$PORT"
set +a
say "1/4 Installing"; node_deps
PY=$(vision_python) || { PY=; echo "Python 3 with venv was not found, so the cameras stay off. Everything else works."; }
say "2/4 Building"; cd "$ROOT/apps/web"; npx next build >"$DATA/build.log" 2>&1 || { tail -30 "$DATA/build.log"; die "The build failed"; }
say "3/4 Creating Demo Bistro"; npx prisma migrate deploy >/dev/null 2>&1; npx tsx src/server/seed/cli.ts
say "4/4 Starting"
PIDS=(); stop() { trap - EXIT INT TERM; kill "${PIDS[@]}" 2>/dev/null || true; wait 2>/dev/null; exit 0; }
trap stop EXIT INT TERM
(exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "$PORT") >"$DATA/web.log" 2>&1 & PIDS+=($!)
if [ -n "$PY" ]; then (cd "$ROOT/services/vision" && exec "$PY" -m uvicorn app.main:app --port "$VPORT" --log-level warning) >"$DATA/vision.log" 2>&1 & PIDS+=($!); fi
wait_http "http://localhost:$PORT/api/health" || { tail -30 "$DATA/web.log"; die "The app did not start"; }
say "Demo Bistro is running:  http://localhost:$PORT/demo"
echo "Walkthrough: docs/DEMO_SCRIPT.md     Stop: Ctrl+C"
wait
