#!/usr/bin/env bash
# Installs Ollama, pulls the models this PC can run, and measures them:  bash scripts/ollama-setup.sh [--all]
#   --all   also pulls and measures the larger candidates (about 30 GB in total)
set -euo pipefail
. "$(dirname "$0")/lib.sh"
[ -f "$ROOT/.env" ] && load_env
RAM=$(awk '/MemTotal/ {printf "%d", $2/1048576 + 0.5}' /proc/meminfo)
TEXT=${OLLAMA_TEXT_MODEL:-gemma3:4b}; VISION=${OLLAMA_VISION_MODEL:-gemma3:4b}
[ "$RAM" -ge 7 ] || die "This PC has ${RAM} GB RAM. The models need 8 GB, so the app will keep using its built-in rules."
command -v ollama >/dev/null || { say "Installing Ollama"; curl -fsSL https://ollama.com/install.sh | sh; }
curl -sf http://127.0.0.1:11434/api/version >/dev/null || { (nohup ollama serve >/tmp/ollama.log 2>&1 &); wait_http http://127.0.0.1:11434/api/version || die "Ollama did not start"; }
T=("$TEXT"); V=("$VISION")
if [ "${1:-}" = --all ]; then T=(gemma3:4b qwen2.5:3b qwen3:4b qwen2.5:7b-instruct); V=(qwen2.5vl:3b gemma3:4b qwen2.5vl:7b); [ "$RAM" -ge 15 ] && V+=(gemma3:12b); fi
for m in $(printf "%s\n" "${T[@]}" "${V[@]}" | sort -u); do say "Pulling $m"; ollama pull "$m"; done
say "Measuring on this PC (results are added to docs/benchmarks/results.jsonl)"
cd "$ROOT/apps/web"; npx tsx src/server/ai/bench.ts text "${T[@]}"; npx tsx src/server/ai/bench.ts vision "${V[@]}"
