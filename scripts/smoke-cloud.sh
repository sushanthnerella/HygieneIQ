#!/usr/bin/env bash
# Checks a freshly installed server the way a customer and an attacker would. Only for a test install on localhost:
#   sudo bash scripts/install-cloud.sh localhost && sudo bash scripts/smoke-cloud.sh
set -uo pipefail
. "$(dirname "$0")/lib.sh"; cd "$ROOT"
grep -q '^SITE_ADDRESS=localhost' .env || die "This makes test restaurants, so it only runs on a localhost install"
U=https://localhost; J=$(mktemp); bad=0; H=(-H 'x-hiq: main' -H 'content-type: application/json')
c() { curl -ks -m 20 "${H[@]}" "$@"; }
is() { if [[ "$2" == *"$3"* ]]; then echo "ok    $1"; else echo "FAIL  $1: got '${2:0:200}', wanted '$3'"; bad=1; fi; }
no() { if [[ "$2" == *"$3"* ]]; then echo "FAIL  $1: got '${2:0:200}'"; bad=1; else echo "ok    $1"; fi; }
code() { c -o /dev/null -w '%{http_code}' "$@"; }
is "healthy, hosted mode, demo off" "$(c $U/api/health)" '"mode":"cloud","demo":false'
is "http moves to https" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/)" "308 https://localhost/"
no "the app itself is not exposed" "$(curl -s -m 3 http://localhost:3000/api/health)" '"ok"'
is "the app does not run as root" "$(docker compose exec -T web id -un)" node
out=$(bash scripts/cloud.sh add-restaurant "Smoke Kitchen" "Asha" 9876543210); CODE=$(grep -oE '[0-9]{6} \(' <<<"$out" | cut -c1-6)
is "the first login code is not the demo code" "$([ -n "$CODE" ] && [ "$CODE" != 123456 ] && echo yes)" yes
is "asking for a code says none was texted" "$(c -d '{"phone":"9876543210"}' $U/api/auth/otp/request)" '"texted":false'
is "the owner signs in with it" "$(c -c "$J" -d "{\"phone\":\"9876543210\",\"code\":\"$CODE\"}" $U/api/auth/otp/verify)" '"role":"owner"'
is "the login cookie is https-only" "$(cat "$J")" $'TRUE\t'
is "and opens their restaurant" "$(c -b "$J" $U/api/me)" "Smoke Kitchen"
is "sign-up needs an email and password" "$(code -d '{"restaurantName":"X","ownerName":"Y","phone":"9876500000"}' $U/api/auth/signup)" 400
is "scripts are sent in Brotli" "$(curl -ksI -H 'accept-encoding: br' "$U$(curl -ks $U/login | grep -oE '/_next/static/[^"]+\.js' | head -1)" | tr -d '\r')" "content-encoding: br"
is "the guide is open to everyone" "$(curl -ks $U/guide)" "Connect your CCTV cameras"
is "demo doors are shut" "$(code -d '{"as":"owner"}' $U/api/demo/enter)" 403
is "live updates pass through the proxy" "$(curl -ksN -m 3 -b "$J" "$U/api/stream?p=main")" "event: ready"
codes=$(for i in $(seq 34); do code -H "x-forwarded-for: 10.1.1.$i" -H "x-hiq-peer: 10.1.2.$i" -d "{\"email\":\"a$i@x.in\",\"password\":\"x\"}" $U/api/auth/login; echo -n ' '; done)
is "a forged address does not reset the login limit" "$codes" "429 429 429 429"
is "browser protections are on" "$(curl -ksI $U/login | tr -d '\r')" "strict-transport-security: max-age"
B=$(bash scripts/cloud.sh backup | tail -1); is "a backup is written" "$B" ".tar.gz"
bash scripts/cloud.sh add-restaurant "Added Later" "Bala" 9876543211 >/dev/null; count() { docker compose exec -T web node_modules/.bin/tsx src/server/portability-cli.ts count; }
is "two restaurants before the restore" "$(count)" "outlets: 2"
bash scripts/cloud.sh restore "$B" >/dev/null 2>&1; is "one after it" "$(count)" "outlets: 1"
is "the owner is still signed in after the restart" "$(c -b "$J" $U/api/me)" "Smoke Kitchen"
rm -f "$J"; [ $bad = 0 ] && say "The server passed every check" || die "Something above failed"
