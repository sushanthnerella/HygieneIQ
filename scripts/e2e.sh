#!/usr/bin/env bash
# Builds once, then runs each Playwright spec file against its own server and database, a few at a time.
cd "$(dirname "$0")/../apps/web" || exit 1
[ "$SKIP_BUILD" = 1 ] || npx next build > /tmp/hiq-build.log 2>&1 || { tail -40 /tmp/hiq-build.log; exit 1; }
i=0; pids=(); names=(); rc=0; t=$(mktemp -d)
for f in ${@:-e2e/*.spec.ts}; do
  i=$((i+1)); n=$(basename "$f" .spec.ts)
  while [ "$(jobs -rp | wc -l)" -ge "${E2E_JOBS:-3}" ]; do sleep 0.3; done
  E2E_PORT=$((3100+i)) E2E_DIR=/tmp/hiq-e2e-$n npx playwright test "$f" --trace off --output "/tmp/hiq-e2e-out-$n" > "$t/$n" 2>&1 & pids+=($!); names+=("$n")
done
for k in "${!pids[@]}"; do if wait "${pids[$k]}"; then echo "ok   e2e ${names[$k]}"; else echo "FAIL e2e ${names[$k]}"; rc=1; tail -45 "$t/${names[$k]}"; fi; done
grep -hE '^ +[0-9]+ (passed|failed)' "$t"/* | awk '{a[$2]+=$1} END {for (k in a) print a[k], k}'
exit $rc
