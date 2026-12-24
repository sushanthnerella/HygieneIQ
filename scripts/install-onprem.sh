#!/usr/bin/env bash
# Installs HygieneIQ on one restaurant's PC (Ubuntu 24.04):  sudo bash scripts/install-onprem.sh
#   --no-services   set everything up but do not create system services (used by the tests)
#   --no-ollama     skip the local AI models; built-in rules are used instead
set -euo pipefail
. "$(dirname "$0")/lib.sh"
SERVICES=1; OLLAMA=1
for a in "$@"; do case $a in --no-services) SERVICES=0;; --no-ollama) OLLAMA=0;; *) die "Unknown option $a";; esac; done
DATA="${HIQ_DATA:-/var/lib/hygieneiq}"; PORT=${PORT:-3000}
say "Checking this PC"
RAM=$(awk '/MemTotal/ {printf "%d", $2/1048576 + 0.5}' /proc/meminfo); echo "$(nproc) CPU cores, ${RAM} GB RAM"
[ "$RAM" -ge 7 ] || echo "Less than 8 GB RAM: the local AI models will not fit, so built-in rules will be used."
if [ "$SERVICES" = 1 ]; then
  [ "$(id -u)" = 0 ] || die "Run this with sudo"
  apt-get update -qq && apt-get install -y -qq curl git python3-venv tesseract-ocr sqlite3 openssl ca-certificates >/dev/null
  command -v node >/dev/null || { curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null; apt-get install -y -qq nodejs >/dev/null; }
  id hygieneiq >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin hygieneiq
fi
mkdir -p "$DATA"; chmod 700 "$DATA"
if [ ! -f "$ROOT/.env" ]; then
  say "Creating settings and secret keys"
  IP=$(lan_ip); [ -n "$IP" ] || { IP=127.0.0.1; echo "No local network found. Edit LAN_URL in .env once this PC is on the Wi-Fi."; }
  (umask 077; cat > "$ROOT/.env" <<ENV
DEPLOYMENT_MODE=onprem
DATABASE_URL=file:$DATA/app.db
DATA_DIR=$DATA
PUBLIC_URL=http://$IP:$PORT
LAN_URL=http://$IP:$PORT
PORT=$PORT
DEMO_MODE=0
APP_SECRET=$(rand)
VISION_SHARED_SECRET=$(rand)
VISION_URL=http://127.0.0.1:8100
WEB_URL=http://127.0.0.1:$PORT
AI_PROVIDER=auto
OLLAMA_URL=http://127.0.0.1:11434
ENV
  )
fi
load_env
say "Installing the app"; node_deps; vision_python >/dev/null || echo "The camera service could not be installed. Check python3-venv."
say "Preparing the database and building"
cd "$ROOT/apps/web"; npx prisma migrate deploy >/dev/null 2>&1; npx next build >"$DATA/build.log" 2>&1 || { tail -30 "$DATA/build.log"; die "The build failed"; }
if npx tsx src/server/portability-cli.ts count | grep -q ': 0'; then
  if [ -n "${RESTAURANT:-}" ]; then npx tsx src/server/portability-cli.ts create "$RESTAURANT" "${OWNER:?Set OWNER}" "${PHONE:?Set PHONE}"
  elif [ -t 0 ]; then
    say "Your restaurant"; echo "Moving from the hosted version? Press Enter now, then run: bash scripts/import-tenant.sh yourfile.hiq"
    read -rp "Restaurant name: " R; if [ -n "$R" ]; then read -rp "Owner's name: " O; read -rp "Owner's mobile number: " P; npx tsx src/server/portability-cli.ts create "$R" "$O" "$P"; npx tsx src/server/portability-cli.ts login-code "$P"; fi
  fi
fi
if [ "$SERVICES" = 1 ]; then
  say "Starting services"
  chown -R hygieneiq "$DATA"; chgrp hygieneiq "$ROOT/.env"; chmod 640 "$ROOT/.env"
  unit() { cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=$2
After=network.target
[Service]
User=hygieneiq
EnvironmentFile=$ROOT/.env
Environment=NODE_ENV=production
WorkingDirectory=$3
ExecStart=$4
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
  }
  unit hygieneiq "HygieneIQ web app" "$ROOT/apps/web" "$(command -v node) node_modules/next/dist/bin/next start -H 0.0.0.0 -p $PORT"
  unit hygieneiq-vision "HygieneIQ camera service" "$ROOT/services/vision" "$ROOT/services/vision/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8100 --log-level warning"
  systemctl daemon-reload; systemctl enable --now hygieneiq hygieneiq-vision
  [ "$OLLAMA" = 1 ] && [ "$RAM" -ge 7 ] && { bash "$ROOT/scripts/ollama-setup.sh" || echo "Local AI was not installed. The built-in rules are used until you run scripts/ollama-setup.sh."; }
  wait_http "http://127.0.0.1:$PORT/api/health" || die "The app did not start. See: journalctl -u hygieneiq"
fi
say "Done. Open ${LAN_URL} on any phone or tablet on the restaurant Wi-Fi."
echo "Write down APP_SECRET from $ROOT/.env and keep it somewhere safe: without it, bank details in a backup cannot be read."
