#!/usr/bin/env bash
# Acceptance cases written from the PRD (apps/web/tests/prd). Cases marked [STILL OPEN] are known gaps:
# see docs/PRD_TEST_REPORT.md. Usage: bash scripts/prd-check.sh [words in the case name, e.g. BILL-06]
cd "$(dirname "$0")/../apps/web" || exit 1
exec npx vitest run -c vitest.prd.config.ts ${1:+-t "$*"}
