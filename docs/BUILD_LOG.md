# Build log

Every step taken during the autonomous build, in order, for review. Decisions and their reasons are in
[DECISIONS.md](DECISIONS.md); current state and test counts are in [BUILD_STATUS.md](BUILD_STATUS.md).

## M0: Foundations (2026-12-23)

1. Read PRD v2.0, TEST_PLAN, DECISIONS. No BUILD_STATUS existed, so this is a fresh build.
2. Checked the machine: 4 vCPU Xeon 2.1 GHz, 15 GB RAM, no GPU, no Docker daemon. Node 22, Python 3.12, Postgres 16 and Chromium present.
3. Installed Ollama 0.40.25 (CPU build), Tesseract 5.3.4 and a Python venv with FastAPI, OpenCV and ONNX Runtime.
4. Pulled all seven candidate models: qwen2.5:3b, qwen3:4b, qwen2.5:7b-instruct, gemma3:4b, gemma3:12b, qwen2.5vl:3b, qwen2.5vl:7b.
5. Scaffolded the pnpm workspace, Next.js app, Prisma schema (all PRD §12 entities) and first migration, with triggers that make the audit log append-only.
6. Wrote failing tests, then the kernel: IST calendar, paise money, encryption, tenant-scoped database client, API router, AI provider with fallback.
7. Added the CI workflow and `.env.example`.

## M1: Tenancy, sign-in, setup, menu

1. Wrote `TC-PLT-01..05` and `TC-MENU-01..02` first, watched them fail, then built the routes.
2. Added a scoped database client check, OTP and password sign-in, roles, feature flags, setup wizard, signed table links, QR sheet PDF, menu editor, staff records and the audit log.
3. Built the shared interface parts and the owner screens.

## M2: Ordering, waiter, kitchen

1. Wrote `TC-QR-01..05` and `TC-ORD-01..06`, then built sessions, shared cart, routing, escalation, KDS, voids and the message outbox.
2. Added the background worker (escalation every second, housekeeping every 15 seconds).
3. Built the customer page, waiter app, kitchen display and table map.
4. Wrote the first Playwright test with three separate devices. It passed, and the screens were checked by eye on phone and desktop sizes.

## M3: Billing, payments, feedback

1. Wrote `TC-BILL-01..04`, `TC-FB-01..03`, `TC-MSG-01..02` and the bill maths tests first.
2. Built bills, discounts with approval, splits, mock UPI, cash and card, refunds, daily closing, GST summary (CSV and PDF), feedback and the Razorpay and WhatsApp adapters.
3. Playwright now covers bill, WhatsApp copy, failed and successful UPI, dish ratings and cash. Each spec file runs on its own server and database so they can run side by side.

## M4 to M7: Food safety, stock, staff, insights

1. Wrote `TC-CMP`, `TC-INV`, `TC-STF`, `TC-AI` and `TC-MENU-03..05` first. Made label and certificate photos to test reading (drawn, slightly rotated, with noise).
2. Two of my own test expectations were wrong and were corrected: the waste cost after a later purchase price, and paid leave for hourly staff.
3. Built the server modules, then the screens, a dashboard and nine reports (CSV and PDF).
4. The demo now has 90 days of generated orders, stock, papers, checklists, attendance and leave.
5. Started the Ollama benchmark of all seven models in the background.

## M8: Cameras

1. Checked model licences first and chose YOLOX-nano over YOLOv8/v10 because of their AGPL licence.
2. Wrote a renderer for a dining room, kitchen and store with drawn people. YOLOX-nano detects them at 0.84 or higher. Bundled three low-resolution sample clips.
3. Wrote the pipeline tests, then motion gate, smoothing, health, blurring, table check, suitability report and the camera worker.
4. Found and fixed one real mistake: an absolute sharpness limit called plain walls "blurred". Blur is now judged only against the camera's own reference picture.
5. Built the web side (state machine, overrides, incidents, event review, retention) and the camera screens.
6. Ran the whole table story in a browser against the real vision service: seat, order, pay, dishes left, cleared, clean.

## M9: Marketing, sign-up, moving

1. Wrote `TC-MKT-01` and `TC-PORT-01..02` first. One test was wrong (it added a manager after exporting) and was corrected to compare with the moment of export.
2. Built captions, posts, schedule, coupons, campaigns, self-serve sign-up, the encrypted export file and its import command, and a small screen for HygieneIQ staff to switch modules per restaurant.
