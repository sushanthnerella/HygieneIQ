# Build status

**All milestones M0 to M11 are built, and their exit gates pass.** Last full run: 25 December 2026. What was fixed since the first build, and what is open: [PRD_TEST_REPORT.md](PRD_TEST_REPORT.md).

| Suite | Passing | Command |
|---|---|---|
| Unit and API (web) | 230 of 230 | `bash scripts/check.sh` |
| Vision and camera link (Python) | 32 of 32 | `bash scripts/test-vision.sh` |
| Cases from the PRD | 93 of 98, 5 known open | `bash scripts/prd-check.sh` |
| Browser (Playwright) | 27 of 27 | `bash scripts/e2e.sh` |
| Browser with no internet | 1 of 1 | `sudo bash scripts/offline-check.sh` |
| Hosted server, from outside | 20 checks | `sudo bash scripts/smoke-cloud.sh` |
| Several servers under load | 9 of 9 | `sudo node scripts/smoke-scale.mjs` |
| Test-plan cases (`TC-*`) with an automated test | 54 of 54 | `bash scripts/tc-coverage.sh` |

Lint, type check and production build also pass.

## Start it

```bash
bash scripts/demo.sh
```

Then open <http://localhost:3000/demo> and follow [DEMO_SCRIPT.md](DEMO_SCRIPT.md).

## Milestones

| | Scope | State |
|---|---|---|
| M0 | Workspace, CI, AI provider with fallback | Done |
| M1 | Restaurants, sign-in, roles, tables, QR codes, menu | Done |
| M2 | QR ordering, waiter alerts and escalation, kitchen display | Done |
| M3 | GST bills, mock UPI and cash, feedback, daily closing | Done |
| M4 | Documents, checklists, tasks, readiness, inspection PDF | Done |
| M5 | Stock, expiry, recipes, waste | Done |
| M6 | Shifts, attendance, leave, payroll | Done |
| M7 | Local AI, model benchmark, forecast, owner chat | Done |
| M8 | Cameras and live table status | Done |
| M9 | Instagram, coupons, campaigns, sign-up, export and import | Done |
| M10 | Local PC install, offline, backup | Done, except as noted below |
| M11 | Translations, demo panel, demo script | Done |

## Not tested, and why

| What | Why it matters |
|---|---|
| Real CCTV | Camera accuracy so far comes from drawn scenes. Expect to tune it on site |
| Live WhatsApp, Razorpay and Instagram | The connections are written, but tested only against stand-in servers |
| System services and a real printer | This build machine has neither. The rest of the installer was run in a clean copy |

## Needed before real customers use it

1. **Try the camera link on a Windows PC with a real CCTV recorder.** It was tested on Linux with a test stream only.
2. A CA to confirm GST and payroll rules, and a food-safety consultant to confirm checklists and intervals.
3. A native reader to check the Hindi and Telugu, which I wrote. The owner's back-office pages are in English with translated menus.
4. The checks listed in [OPERATIONS.md](OPERATIONS.md).

## Left out on purpose

- Items the PRD marks **P2 (later)**: automatic sold-out from stock (INV-07), suppliers and purchase orders (INV-08), tips records (STF-07; advances are built), handwash visits (CAM-16), anomaly alerts (AI-07), boosted ads (MKT-03), multi-outlet comparison (DASH-06). Campaign results (MKT-06) are built for coupons only.
- Optional encrypted cloud backup for a local PC (PRD §11).
- Background phone notifications when the waiter page is closed (ADR-106).

## Decisions

All in [DECISIONS.md](DECISIONS.md): ADR-101 AI models, 102 stack, 103 cameras, 104 tenant isolation, 105 sign-in, 106 order routing, 107 pictures and fonts, 108 bills, 109 feedback labels, 110 food safety, 111 stock, 112 payroll, 113 forecast and chat, 114 marketing, 115 moving a restaurant, 116 local PC, 117 translations, 118 privacy, 119 several servers, 120 sign-up, 121 camera link, 122 speed choices.
