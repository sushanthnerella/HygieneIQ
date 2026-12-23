#!/usr/bin/env bash
# Lint, types, unit/API tests and vision tests, in parallel. Prints each log; fails if any fails.
cd "$(dirname "$0")/../apps/web" || exit 1
t=$(mktemp -d); pids=(); names=()
run() { local n=$1; shift; ("$@" >"$t/$n" 2>&1) & pids+=($!); names+=("$n"); }
run lint npx eslint --cache --cache-location node_modules/.cache/eslint --no-error-on-unmatched-pattern src tests e2e
run types npx tsc --noEmit
run tests npx vitest run
[ -n "$(ls ../../services/vision/tests/test_*.py 2>/dev/null)" ] && run vision bash ../../scripts/test-vision.sh
rc=0
for i in "${!pids[@]}"; do if wait "${pids[$i]}"; then echo "ok   ${names[$i]}"; else echo "FAIL ${names[$i]}"; tail -${LINES_MAX:-60} "$t/${names[$i]}"; rc=1; fi; done
grep -hE '^ +(Test Files|Tests) |passed|failed' "$t"/tests "$t"/vision 2>/dev/null | tail -6
exit $rc
