# Shared helpers. Source this from the other scripts.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }
rand() { local r; r=$(head -c 64 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9'); echo "${r:0:40}"; }
load_env() { [ -f "$ROOT/.env" ] || die "No .env file. Run scripts/install-onprem.sh or scripts/demo.sh first."; set -a; . "$ROOT/.env"; set +a; }
node_deps() {
  command -v node >/dev/null || die "Node.js 22 is needed: https://nodejs.org"
  [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || die "Node.js 22 or newer is needed (found $(node -v))"
  command -v pnpm >/dev/null || corepack enable 2>/dev/null || npm install -g pnpm@10
  (cd "$ROOT" && pnpm install --frozen-lockfile --prefer-offline >/dev/null && pnpm --filter web db:generate >/dev/null)
}
vision_python() {
  VENV="${VISION_VENV:-$ROOT/services/vision/.venv}"
  if [ ! -x "$VENV/bin/python" ]; then
    command -v python3 >/dev/null || return 1
    python3 -m venv "$VENV" >/dev/null 2>&1 || return 1
    "$VENV/bin/pip" install -q -r "$ROOT/services/vision/requirements.txt" || return 1
  fi
  echo "$VENV/bin/python"
}
lan_ip() { hostname -I 2>/dev/null | tr ' ' '\n' | grep -m1 -E '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' || true; }
wait_http() { for _ in $(seq "${2:-60}"); do curl -sf "$1" >/dev/null 2>&1 && return 0; sleep 0.5; done; return 1; }
