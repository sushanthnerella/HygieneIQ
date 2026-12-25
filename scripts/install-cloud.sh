#!/usr/bin/env bash
# Puts HygieneIQ on one cloud server (Ubuntu 24.04), with https:   sudo bash scripts/install-cloud.sh app.example.com
#   --demo      a public demo: Demo Bistro, login code 123456, simulated payments. Never for a real restaurant
#   --cameras   also run the camera service        --ai   also run local AI models (8 GB memory or more)
#   --servers N run N app servers with Postgres and Redis (4 GB memory for 2). Choose it at the first install: data does not move from SQLite by itself
#   --tracing   record the path of each request, to find slow parts (see docs/OPERATIONS.md)
#   --invite-only   no public sign-up; you add each restaurant with scripts/cloud.sh
# Safe to run again: settings, keys and data are kept. Step-by-step guide: docs/DEPLOY_AWS.md
set -euo pipefail
. "$(dirname "$0")/lib.sh"
DOMAIN=""; DEMO=0; PROFILES=(); SERVERS=1; SIGNUP=
while [ $# -gt 0 ]; do a=$1; shift; case $a in --servers) SERVERS=${1:?Give a number after --servers}; shift;; --tracing) PROFILES+=(tracing);; --invite-only) SIGNUP=closed;; --demo) DEMO=1;; --cameras) PROFILES+=(cameras);; --ai) PROFILES+=(ai);; -*) die "Unknown option $a";; *) DOMAIN=$a;; esac; done
[[ "$SERVERS" =~ ^[1-9]$ ]] || die "--servers takes a number from 1 to 9"
[ "$DEMO$SERVERS" = 11 ] || [ "$DEMO" = 0 ] || die "A demo runs on one server"
[ "$(id -u)" = 0 ] || die "Run this with sudo"
[[ "$DOMAIN" =~ ^[a-z0-9.-]+$ ]] || die "Give your domain name, for example: sudo bash scripts/install-cloud.sh app.example.com"
say "1/5 Checking this server"
command -v docker >/dev/null || { apt-get update -qq; apt-get install -y -qq docker.io docker-compose-v2 docker-buildx curl python3 >/dev/null; systemctl enable --now docker; }
docker compose version >/dev/null 2>&1 || die "Docker Compose is missing. Install the docker-compose-v2 package."
RAM=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo); echo "$(nproc) CPUs, ${RAM} MB memory"
if [ "$RAM" -lt 3500 ] && [ -z "$(swapon --noheadings 2>/dev/null)" ]; then
  echo "Under 4 GB of memory, so adding 4 GB of swap for the build"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && { grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab; }
fi
if [ "$DOMAIN" != localhost ]; then
  me=$(curl -fsm 5 https://checkip.amazonaws.com || true); to=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}' || true)
  if [ -n "$me" ] && [ "$me" != "$to" ]; then
    echo "$DOMAIN points to '${to:-nothing}', but this server is $me. Fix the DNS record first, or the https certificate cannot be issued."
    [ "${SKIP_DNS_CHECK:-0}" = 1 ] || die "Stopped. (SKIP_DNS_CHECK=1 continues anyway, for example behind a load balancer.)"
  fi
fi
say "2/5 Settings and keys"
cd "$ROOT"
if [ ! -f .env ]; then
  (umask 077; cat > .env <<ENV
DEPLOYMENT_MODE=cloud
DEMO_MODE=$DEMO
APP_SECRET=$(rand)
VISION_SHARED_SECRET=$(rand)
ENV
  )
  echo "Created .env with new secret keys"
fi
[ "$DEMO" = "$(sed -n 's/^DEMO_MODE=//p' .env)" ] || die "This server was set up with DEMO_MODE=$(sed -n 's/^DEMO_MODE=//p' .env). Demo and real restaurants must not share a server."
was=$(grep -q '^DB_PROVIDER=postgresql' .env && echo many || echo one)
[ -f data/app.db ] || [ "$was" = many ] || was=$([ "$SERVERS" -gt 1 ] && echo many || echo one)
if [ "$was" = many ] && [ "$SERVERS" = 1 ]; then SERVERS=$(sed -n 's/^WEB_SERVERS=//p' .env); SERVERS=${SERVERS:-2}; fi
[ "$was" = one ] && [ "$SERVERS" -gt 1 ] && die "This server already has data in SQLite. To use several servers, install on a new machine with --servers and move each restaurant with an export (Settings, Move)."
put() { sed -i "/^$1=/d" .env; echo "$1=$2" >> .env; }
put SITE_ADDRESS "$DOMAIN"; put PUBLIC_URL "https://$DOMAIN"
put COMPOSE_PROFILES "$(IFS=,; echo "${PROFILES[*]}")"
grep -q '^AI_PROVIDER=' .env || put AI_PROVIDER "$([[ " ${PROFILES[*]} " == *" ai "* ]] && echo auto || echo fallback)"
[ -n "$SIGNUP" ] || SIGNUP=$(sed -n 's/^SIGNUP=//p' .env); put SIGNUP "${SIGNUP:-open}"
if [ "$SERVERS" -gt 1 ]; then
  put DB_PROVIDER postgresql; put WEB_SERVERS "$SERVERS"; put COMPOSE_FILE docker-compose.yml:docker-compose.scale.yml
  grep -q '^POSTGRES_PASSWORD=' .env || put POSTGRES_PASSWORD "$(rand)"
  # 2 AM in India. With one server the app does this itself.
  [ -d /etc/cron.d ] && echo "30 20 * * * root bash $ROOT/scripts/cloud.sh backup >/var/log/hygieneiq-backup.log 2>&1" > /etc/cron.d/hygieneiq-backup
fi
[[ " ${PROFILES[*]} " == *" tracing "* ]] && put OTEL_EXPORTER_OTLP_ENDPOINT http://tracing:4318 || sed -i '/^OTEL_EXPORTER_OTLP_ENDPOINT=/d' .env
mkdir -p data && chown 1000:1000 data && chmod 700 data
say "3/5 Building (5 to 10 minutes the first time)"; docker compose build
say "4/5 Starting"; docker compose up -d --remove-orphans --wait --wait-timeout 180 || { docker compose logs --tail 40; die "It did not start. The log is above."; }
k=(); [ "$DOMAIN" = localhost ] && k=(-k)
for _ in $(seq 60); do curl -fsS "${k[@]}" -m 5 "https://$DOMAIN/api/health" >/dev/null 2>&1 && ok=1 && break; sleep 2; done
[ "${ok:-0}" = 1 ] || die "The app runs, but https://$DOMAIN does not answer yet. Check that ports 80 and 443 are open and the DNS record is right, then: sudo docker compose logs proxy"
say "5/5 Done: https://$DOMAIN"
if [ "$DEMO" = 1 ]; then echo "Open https://$DOMAIN/demo"; else
  [ "${SIGNUP:-open}" = open ] && echo "Anyone can now create a restaurant at https://$DOMAIN/signup. The guide for them is https://$DOMAIN/guide"
  echo "Or add one yourself:  sudo bash scripts/cloud.sh add-restaurant \"Restaurant name\" \"Owner's name\" 98xxxxxxxx"
  echo "Keep a copy of APP_SECRET from $ROOT/.env somewhere safe. Without it, bank details in a backup cannot be read."
fi
