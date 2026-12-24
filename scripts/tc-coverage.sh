#!/usr/bin/env bash
# Lists every TC-* in docs/TEST_PLAN.md and the test files that name it. Fails if one has none.
cd "$(dirname "$0")/.." || exit 1
python3 - <<'P'
import glob, re, sys
plan = sorted(set(re.findall(r"^\| `(TC-[A-Z]+-\d+)`", open("docs/TEST_PLAN.md").read(), re.M)))
files = {f: open(f).read() for p in ("apps/web/tests/**/*.ts", "apps/web/e2e*/*.ts", "services/vision/tests/*.py") for f in glob.glob(p, recursive=True)}
def names(text):
    out = set(re.findall(r"TC-[A-Z]+-\d+", text))
    for line in re.findall(r"TC-[^\n]*", text):  # "TC-QR-01, ORD-02" and "TC-CAM-01 to 04"
        out |= {"TC-" + x for x in re.findall(r"\b(?:PLT|MENU|QR|ORD|BILL|FB|MSG|INV|STF|CMP|CAM|AI|MKT|PORT|ONP)-\d\d", line)}
        for a, b, c in re.findall(r"(TC-[A-Z]+-)(\d\d) to (\d\d)", line): out |= {f"{a}{i:02}" for i in range(int(b), int(c) + 1)}
    return out
have = {f: names(t) for f, t in files.items()}
missing = 0
for tc in plan:
    where = [f.split("/", 2)[-1] for f, n in have.items() if tc in n]
    missing += not where
    print(f"{tc:12} {', '.join(sorted(where)) or 'NO TEST'}")
print(f"{len(plan) - missing} of {len(plan)} test-plan cases have an automated test")
sys.exit(missing > 0)
P
