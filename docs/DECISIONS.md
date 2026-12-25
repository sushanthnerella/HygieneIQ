# HygieneIQ — Architecture & Engineering Decision Log

Companion to [PRD v2.0](../PRD_v2.0.md) · Updated continuously during autonomous builds ([prompts/BUILD_PROMPT.md](../prompts/BUILD_PROMPT.md))

> **Instruction for the autonomous build agent (Claude Opus):**
> Every time you make a technical, model, schema, UX, or scope trade-off during your build session, **append a new entry (`ADR-101`, `ADR-102`, …) in Section 2** before moving to the next milestone. Never make silent assumptions—the founder will read this file first after your scheduled session finishes.

---

## 1. Baseline Product & Architecture Decisions (Pre-Build)

### ADR-001: Single Codebase for Hosted Multi-Tenant SaaS and Single-Node Local PC
- **Status:** Accepted (2026-12-23)
- **Context:** We want to host HygieneIQ as a multi-tenant cloud SaaS for demos and online restaurants, and also run the exact same software offline-first on a local PC inside a restaurant when broadband is unreliable. Commercial pricing and billing plans are handled outside the software build.
- **Decision:** Build a single web/API + Python vision monorepo controlled by `DEPLOYMENT_MODE=cloud|onprem`. Use Prisma with SQLite supported out-of-the-box for single-node demo/on-prem and Postgres compatibility for scaled multi-tenant cloud. Include a tenant export/import bundle (`PORT-02`) to migrate a restaurant workspace between cloud SaaS and a local PC in one command.
- **Consequences:** Avoids maintaining two separate products; forces clean adapter boundaries for storage, networking, and messaging.

### ADR-002: Local AI via Ollama (Qwen + Gemma) with Mandatory Deterministic Fallback
- **Status:** Accepted (2026-12-23)
- **Context:** Per-call cloud LLM/VLM API fees add recurring variable costs and external dependencies, whereas local open models keep inference self-contained on both our server and an on-prem PC. At the same time, automated CI tests and low-RAM environments may not always have a 12B multimodal model loaded.
- **Decision:**
  1. Route all LLM/VLM tasks through an `AIProvider` interface backed by **Ollama**:
     - Text tasks (dish descriptions, Instagram captions, feedback sentiment, daily digest, tool-based owner chat): benchmark `qwen2.5:7b-instruct` vs `qwen3:4b` / `qwen2.5:3b`.
     - Vision tasks (table clean vs needs-cleaning crop check, ingredient/certificate OCR): benchmark `gemma3:12b` vs `gemma3:4b` / `qwen2.5vl:7b`.
  2. Use lightweight **ONNX CPU person detection** (YOLO-nano class) for continuous 1 fps table occupancy and motion gating—never invoke a 7B/12B VLM on every video frame.
  3. Ship a deterministic `FallbackAIProvider` (rule/template/heuristic + Tesseract/regex or fixture parser) so all features and tests pass deterministically even without a GPU.
- **Consequences:** Zero recurring AI token cost in production; build agent must benchmark installed Ollama models on fixture samples during Milestone `M7` and record latency/accuracy in `ADR-101`.

### ADR-003: Designing Specifically for 2–3 Non-HD (Low-Resolution) CCTV Cameras
- **Status:** Accepted (2026-12-23)
- **Context:** Real Indian restaurants usually provide NVR substreams (`352×288` CIF to `640×360` / `704×576` D1, compressed, variable lighting) across only 2–3 cameras. Pretending low-res streams can detect tiny hygiene details (like thin gloves or small crumbs) causes false-alarm fatigue.
- **Decision:**
  - Cap standard outlets at **3 cameras** (Cam 1: Dining tables; Cam 2: Kitchen line; Cam 3: Wash/storage).
  - Crop table/zone polygons before classification and fuse **POS billing events + person detection + event-triggered VLM crop checks** for the table state machine (`vacant_clean → occupied → vacated_needs_cleaning → cleaning → vacant_clean`).
  - Gate detections via a setup **Camera Suitability Score** (pixels-per-table, brightness, blur) and explicitly disable unsupported low-res detections (gloves, floor spills, cockroaches) while keeping staff one-tap override on the live table map.
- **Consequences:** High reliability on high-value table turnover and occupancy; honest expectations on kitchen hygiene signals.

### ADR-004: Waiter Physical Confirmation Gate on QR Orders
- **Status:** Accepted (2026-12-23)
- **Context:** Public table QR codes are vulnerable to prank orders, accidental taps, or kids playing with phones, wasting kitchen ingredients.
- **Decision:** QR orders create a `PENDING_CONFIRMATION` order, auto-assign an on-shift waiter (section match → least active tables), trigger a ringing push alert + optional call alert with a 60-second acknowledgement SLA (auto-escalating on timeout), and only release the KOT to the Kitchen Display after the waiter physically confirms (and optionally edits/adds items) with the customer.
- **Consequences:** Zero wasted kitchen food from prank scans and preserves personal hospitality while still saving waiter menu-taking time.

### ADR-005: Mock Adapters + Visible In-App Messaging Outbox for 100% Demoability
- **Status:** Accepted (2026-12-23)
- **Context:** Every workflow (WhatsApp GST bill, waiter ringing call, post-payment dish rating prompt, expiry alerts, payslips, Instagram publishing) must be demonstrable end-to-end in the hosted SaaS demo without paid third-party credentials.
- **Decision:** Wrap WhatsApp, SMS, Voice Call, UPI Payment, and Instagram Graph API behind clean provider interfaces defaulting to `MockAdapter`. Every mocked message/call/post renders live in an interactive **Demo Outbox & Control Panel** so users and testers can click links (e.g., pay UPI, submit dish ratings) directly during a demo.
- **Consequences:** Self-contained demo; production cutover only requires plugging real API keys into the live adapters.

### ADR-006: Policy, Legal & Privacy Guardrails
- **Status:** Accepted (2026-12-23)
- **Context:** Combining POS, GST, payroll, cameras, and marketing carries regulatory and platform-ban risks if implemented carelessly.
- **Decision:**
  - **GST & Payroll:** All tax slabs and statutory deductions (PF/ESI/PT) are configurable placeholders with clear CA-verification disclaimers; export accountant-ready summaries rather than claiming automated government filing.
  - **Messaging & Marketing:** Separate transactional consent from marketing opt-in (unticked by default); honour `STOP` immediately; no unsolicited spam blasts.
  - **Public Reviews:** Never gate Google review links by star rating (all customers see the same link).
  - **Cameras:** No face recognition, no employee ranking from video, automatic face blurring on saved evidence frames.

### ADR-007: Refurbished On-Prem PC Target Spec
- **Status:** Accepted (2026-12-23)
- **Context:** When deployed locally at a restaurant, the system must run reliably on an affordable second-hand/refurbished office PC.
- **Decision:** Target refurbished business mini-tower/SFF PC (Intel Core i5 8th/9th Gen or Ryzen 5, **16 GB RAM**, 256–512 GB SSD, Ubuntu 24.04 LTS, wired Ethernet) + 80mm ESC/POS thermal printer. Default to quantized 3B–7B Ollama models on CPU-only boxes, unlocking `gemma3:12b` when ≥16 GB RAM (or discrete ≥8 GB GPU) passes the installer benchmark.

---

## 2. Autonomous Build Agent Decision Log (`ADR-101+`)

*The scheduled build agent must append entries below using this template:*

```markdown
### ADR-1XX: <Short Title>
- **Timestamp / Milestone:** <YYYY-MM-DD HH:MM> · <M0..M11>
- **Context:** <What problem, ambiguity, or environment constraint came up?>
- **Options Considered:** <Option A vs Option B>
- **Decision:** <Exact choice made>
- **Rationale & Trade-offs:** <Why this won; any limitation>
- **Verification:** <Test IDs or benchmark numbers proving it works>
```

Required agent ADRs during the build:
- **`ADR-101` (AI Model Benchmark & Selection):** Results of testing available Ollama models (`qwen` 4B/7B, `gemma3:12b`, `qwen2.5vl`, or fallback) on latency, RAM, JSON reliability, OCR, and low-res table clean/dirty crops.
- **`ADR-102` (Stack, Database & Realtime Choice):** Final monorepo layout, DB engine configuration (SQLite/Postgres), and WebSocket/SSE implementation.
- **`ADR-103` (Vision Pipeline & Low-Res Table State Tuning):** Frame resolution, polygon cropping, motion threshold, and temporal smoothing parameters chosen.
- **`ADR-104+`:** Any additional schema, security, UX, or scope decisions taken during `M0`–`M11`.

---

### ADR-101: AI Model Benchmark & Selection
- **Timestamp / Milestone:** 2026-12-24 06:10 IST · M7
- **Context:** Pick local models that run on a refurbished PC. All seven candidates were pulled and run with Ollama 0.40.25 on 4 Xeon cores at 2.1 GHz with 16 GB RAM, as a CPU-only install. Prompts and code are the app's own (`apps/web/src/server/ai/bench.ts`). Raw answers are in `docs/benchmarks/results.jsonl`.

  **Text** (10 reviews in English, Hindi, Telugu and Hinglish; 12 owner questions)

  | Model | RAM | Valid JSON | Mood | Topic | Right report | Right period | Seconds per question |
  |---|---|---|---|---|---|---|---|
  | qwen2.5:3b | 2.5 GB | 24/24 | 10/10 | 9/10 | 10/12 | 9/12 | 2.9 * |
  | qwen3:4b | 3.6 GB | 24/24 | 10/10 | 10/10 | **12/12** | 8/12 | 3.8 * |
  | qwen2.5:7b-instruct | 5.2 GB | 24/24 | 10/10 | 10/10 | **12/12** | 9/12 | 5.2 * |
  | **gemma3:4b** | **2.9 GB** | 24/24 | 10/10 | 10/10 | 11/12 | **10/12** | 5.0 |

  **Photos** (12 table crops from drawn scenes, 2 labels, 2 certificates; the two largest models got a third of the set)

  | Model | RAM | Table clean or dirty | Label fields | Certificate type and date | Seconds per table |
  |---|---|---|---|---|---|
  | qwen2.5vl:3b | 3.1 GB | 10/12 | 4/4 | 4/4 | 29.7 * |
  | **gemma3:4b** | **2.9 GB** | **12/12** | 4/4 | 4/4 | **25.8** |
  | qwen2.5vl:7b | 5.8 GB | 4/4 | 2/2 | 2/2 | 40.3 |
  | gemma3:12b | 8.2 GB | 3/4 (1 crash) | 2/2 | 2/2 | 35.4 |

  \* Measured while tests were running on the same cores, so these times are too high. Accuracy is not affected. The rows without a star ran with less or no other load, but these figures are still only a rough guide to speed.

- **What the scores hide** (found by reading the answers):
  1. **Hindi and Telugu.** All Qwen models wrote near-nonsense ("Chicken Dum Biryani" became "silver ... no job"). Gemma is fluent, but in Telugu it wrote potato for brinjal and asafoetida for tamarind, and in one of two Hindi runs it wrote okra for brinjal. On a menu that is an allergy risk.
  2. **Digits.** gemma3:4b dropped one digit from a 14-digit FSSAI number with no sign of doubt. Tesseract read it correctly in under a second.
  3. **Invented discounts.** Given the code BIRYANI15, Gemma wrote "15% off".
  4. **Memory.** gemma3:12b was killed twice for lack of memory when a second model was loaded. It reached 10.7 GB in use.
- **Decision:**
  - **`gemma3:4b` for everything**, so only one 2.9 GB model stays in memory. Each job's model can be changed: `OLLAMA_TEXT_MODEL`, `OLLAMA_WRITING_MODEL`, `OLLAMA_VISION_MODEL`.
  - Labels and certificates: Tesseract first; the model only fills missing fields; an FSSAI number must have 14 digits.
  - Dish descriptions: the model writes English only. Hindi and Telugu come from a template with a fixed ingredient list. Captions: English and Hindi from the model, Telugu from a template.
  - A caption containing a number the owner did not give is rejected.
  - Owner chat: the model picks the report; words like "last week" and "top 5" are read by rule.
  - The built-in rules (`FallbackAIProvider`) take over whenever Ollama is off, slow or wrong.
- **Rationale & Trade-offs:** This departs from ADR-002, which expected Qwen for text. qwen3:4b picks reports slightly better (12 against 11) but would add 3.6 GB and cannot write Hindi. The larger models gave no measurable gain on these fixtures. **Limits:** the set is small, and the table crops are drawn, not real CCTV. `scripts/ollama-setup.sh --all` repeats all of this on the target PC.
- **Verification:** `docs/benchmarks/results.jsonl`; `tests/unit/ai-provider.test.ts` (against a stand-in Ollama); live check of descriptions, chat, captions and table checks through the running app.

### ADR-102: Stack, Database & Realtime Choice
- **Timestamp / Milestone:** 2026-12-23 23:10 · M0
- **Context:** One codebase must run as multi-tenant SaaS and on a single refurbished PC with no internet.
- **Options Considered:** (a) Next.js + Prisma + SSE as the PRD suggests; (b) separate API server + SPA; Socket.IO vs Server-Sent Events; Redis queue vs in-process worker; Chromium-printed PDFs vs a PDF library.
- **Decision:**
  - pnpm workspace with `apps/web` (Next.js 16, React 19, Prisma 6, Tailwind 4) and `services/vision` (Python FastAPI).
  - All API calls go through one typed route table (`src/server/api`), mounted at `/api/[...path]`. Access roles, body validation, rate limits and the tenant scope are applied there, once.
  - SQLite by default, one connection, so writes queue rather than fail. Postgres uses the same schema with the provider switched by script.
  - Server-Sent Events for realtime; the browser re-reads the affected data when an event arrives.
  - The job worker runs inside the web process.
  - PDFs use `pdfkit` with a bundled font.
- **Rationale & Trade-offs:** One process and one file database is the easiest thing to install, back up and restore on a restaurant PC. SSE is plain HTTP, reconnects by itself and only needs to flow one way. Limitation: the event bus and worker are in-process, so the cloud version must run as **one web instance** until a shared bus (for example Postgres LISTEN/NOTIFY) is added. Prisma 6 and TypeScript 5.9 were pinned instead of the newest majors for stability.
- **Verification:** `tests/unit/kernel.test.ts`; realtime and offline checks in `TC-ORD-02`, `TC-ONP-01`.

### ADR-104: Tenant isolation is enforced by the database client
- **Timestamp / Milestone:** 2026-12-23 23:10 · M0
- **Context:** Relying on every query to remember `where outletId` will eventually leak data.
- **Options Considered:** Manual filters; Postgres row-level security (not available in SQLite); a scoped client.
- **Decision:** `scopedDb(outletId)` wraps Prisma and adds `outletId` to every filter and every insert. Route handlers only receive the scoped client.
- **Rationale & Trade-offs:** Works the same on SQLite and Postgres. Handlers must still look up IDs that arrive in a request before linking to them; the scoped lookup returns 404 for another tenant's ID.
- **Verification:** `TC-PLT-01`.

### ADR-105: Sign-in, demo code and staff login codes
- **Timestamp / Milestone:** 2026-12-23 23:25 · M1
- **Context:** The PRD wants phone OTP with a fixed code in the demo. A local PC has no SMS provider, and may have no internet.
- **Options Considered:** Fixed PIN per person; SMS only; manager-issued codes.
- **Decision:** The fixed code `123456` works only when `DEMO_MODE=1`. Otherwise codes are random. A manager can show a 10-minute login code for a staff member from the Staff page. Owners can also set an email and password. Sessions are httpOnly cookies, and several logins can be open in one browser so the demo panel can show four roles at once.
- **Rationale & Trade-offs:** Works offline without weakening production. **Never set `DEMO_MODE=1` on a server holding real restaurants:** anyone who knows a phone number could sign in.
- **Verification:** `TC-PLT-02`.

### ADR-106: How orders reach a waiter
- **Timestamp / Milestone:** 2026-12-23 23:35 · M2
- **Context:** PRD ORD-01 to ORD-04 leave ties and hand-overs open.
- **Decision:** The waiter already serving the table keeps it. Otherwise: section waiters first, then anyone checked in; fewest active tables wins, then whoever was alerted longest ago. "On shift" means checked in today. Unanswered alerts go to one backup waiter, then to the manager, where they stay until handled. If nobody is checked in, the manager is alerted at once.
- **Decision (voids):** A signed-in owner or manager can void directly; everyone else needs a manager PIN, limited to 5 tries in 5 minutes.
- **Rationale & Trade-offs:** The app rings while the waiter page is open, and the phone-call alert covers a locked phone. Background web push was left out because it needs HTTPS and internet, which a LAN install does not have.
- **Verification:** `TC-ORD-01` to `TC-ORD-06`.

### ADR-107: Dish pictures and fonts are bundled
- **Timestamp / Milestone:** 2026-12-23 23:40 · M2
- **Decision:** Dishes without a photo get a small drawing by dish type. The Anek font family (Latin, Devanagari, Telugu; OFL licence) is served by the app itself. PDFs use DejaVu Sans and are in English.
- **Rationale & Trade-offs:** No internet requests from the customer page, so it is light and works offline. Hindi and Telugu PDFs would need another font and shaping work.
- **Verification:** `TC-QR-01` (menu visible in under 2.5 s).

### ADR-108: Bills, invoice numbers and payments
- **Timestamp / Milestone:** 2026-12-23 23:55 · M3
- **Context:** Invoice numbers must be sequential and never reused, but guests keep ordering after asking for the bill.
- **Decision:**
  - A number (`2026-27/00001`) is given when the bill is made, inside the same database transaction. If the order changes before payment, that invoice is cancelled and kept, and the next bill gets the next number. A bill with a part payment cannot change.
  - Tax is computed per GST rate, half CGST and half SGST; the discount and service charge are spread across rates; the total is rounded to the rupee with a round-off line.
  - Refunds are for the whole bill and appear as negative rows in the GST summary on the day of the refund.
  - Payments go through an adapter. The default is the mock UPI screen. A Razorpay adapter is included and marks a bill paid only from a signed webhook with the right amount.
- **Rationale & Trade-offs:** Cancelled invoices are visible gaps in *paid* bills but not in the ledger, which is what auditors expect. **The Razorpay and WhatsApp adapters have been tested only against local stand-in servers, not the live services.** Your CA must confirm rates and invoice format.
- **Verification:** `TC-BILL-01` to `TC-BILL-04`.

### ADR-109: Feedback is labelled twice
- **Timestamp / Milestone:** 2026-12-23 23:58 · M3
- **Decision:** A word list (English, Hindi, Telugu) labels each comment at once, so a hygiene complaint alerts the manager without waiting for a model. If Ollama is running, it refines the labels in the background.
- **Rationale & Trade-offs:** Alerts do not depend on a slow CPU model.
- **Verification:** `TC-FB-02`.

### ADR-110: Compliance scoring, reminders and checklists
- **Timestamp / Milestone:** 2026-12-24 05:30 IST · M4
- **Decision:** Readiness is 100 points: licences 40, staff medicals 15, daily checklists over 7 days 25, corrective tasks 10, improvement notices 10. Each lost point has a reason on screen. Reminders use the nearest threshold still ahead (60/30/15/7/1), so a day the system was off does not lose a reminder. Checklist times are the server's; the phone's time is kept only as a note. A failed check opens a task.
- **Rationale & Trade-offs:** Simple enough for an owner to check by hand. **The point weights and intervals are my placeholders; a food-safety consultant should confirm them.**
- **Verification:** `TC-CMP-01` to `TC-CMP-03`.

### ADR-111: Stock deduction
- **Timestamp / Milestone:** 2026-12-24 05:32 IST · M5
- **Decision:** Stock goes down when the waiter confirms, from the batch that expires first, skipping expired batches. If the records are short, the order still goes through and the gap is logged. Voiding before cooking starts puts stock back.
- **Rationale & Trade-offs:** Never stops service because of a counting mistake. Making a dish unavailable automatically when an ingredient runs out is P2 (INV-07) and is not built.
- **Verification:** `TC-INV-01` to `TC-INV-03`.

### ADR-112: Payroll rules
- **Timestamp / Milestone:** 2026-12-24 05:35 IST · M6
- **Decision:** Monthly staff are paid for every day employed except unpaid leave and days marked absent, so blank days count as paid weekly offs. The screen warns how many days have no record. Overtime is salary / days in month / 8 hours, times a multiplier. Advances that do not fit are carried forward. Only the owner can make payroll final.
- **Rationale & Trade-offs:** Assuming blank days are unpaid would wrongly cut pay whenever someone forgets to check in. PF, ESI and professional tax are off by default.
- **Verification:** `TC-STF-02` gives exactly ₹16,300.

### ADR-113: Forecast, insights and owner chat
- **Timestamp / Milestone:** 2026-12-24 05:40 IST · M7
- **Decision:** The forecast is a weekday and hour average over 8 weeks (recent weeks count more), blended with that day's usual shape and a damped trend. Accuracy is measured on the last 7 days using only earlier data. In owner chat a model may only pick from ten read-only reports; the numbers and the sentence come from code. The daily digest does not use a model at all.
- **Rationale & Trade-offs:** No model can invent a figure or reach the database. On the demo's generated history the hourly error is 22%; **real restaurants will differ**, so the screen shows the restaurant's own error.
- **Verification:** `TC-AI-01`, `TC-AI-02`, `TC-MENU-05`.

### ADR-103: Vision Pipeline & Low-Res Table State Tuning
- **Timestamp / Milestone:** 2026-12-24 05:55 IST · M8
- **Context:** Two or three compressed, sub-HD cameras on a CPU-only PC.
- **Options Considered:** YOLOv8/v10 nano (AGPL-3.0, which would force the product to be open source or need a paid licence) vs YOLOX-nano (Apache-2.0). Per-frame vision-model calls vs event-triggered calls.
- **Decision:**
  - **Detector:** YOLOX-nano, 416 px letterboxed, score ≥ 0.4, about 11 ms a frame here. Wider pictures are shrunk to 704 px.
  - **Table assignment:** at least 40% of the lower half of a person's box must fall in the table's shape; each person counts for one table.
  - **Smoothing at 1 fps:** 3 of the last 5 frames to become occupied; 5 empty frames in a row to become vacant.
  - **Motion gate:** 0.3% of pixels changing by more than 12 levels.
  - **State machine:** the bill decides when a table is finished, the camera when it is empty (30 s), the vision check when it is clean (re-checked every 20 s). An unpaid table never becomes vacant because someone was hidden. A late model answer is ignored if guests have sat down.
  - **Clean check without a model:** share of the table centre that differs from the clean reference picture, limit 5%.
  - **Health:** compared with the camera's own reference; three bad frames in a row before an incident.
  - **Privacy:** heads of all detected people are blurred, plus any face found by YuNet (MIT). The web app refuses evidence not marked as blurred. Evidence is deleted after 7 days.
- **Rationale & Trade-offs:** Occupancy never waits for the slow model. Demo rooms and people are drawn, so nobody's likeness is used. **All accuracy so far is on these drawn scenes. It has not been tested on real CCTV**; expect to tune the limits on site. The head-cover check only recognises light-coloured caps and is labelled experimental.
- **Verification:** `TC-CAM-01` to `TC-CAM-06`: 26 Python tests, 16 API tests, and 2 browser tests running the real vision service.

### ADR-114: Marketing rules
- **Timestamp / Milestone:** 2026-12-24 06:25 IST · M9
- **Decision:** Consent is checked twice, when a campaign is sent and again just before delivery, so a STOP in between still counts. Coupons are counted when the bill is paid, not when tried. The coupon code is added to a caption if the model leaves it out. The Instagram adapter follows Meta's container-then-publish flow.
- **Rationale & Trade-offs:** The live Instagram adapter needs a public https photo and **has not been run against Meta**.
- **Verification:** `TC-MKT-01`, `TC-MSG-02`.

### ADR-115: Moving a restaurant between cloud and local PC
- **Timestamp / Milestone:** 2026-12-24 06:28 IST · M9
- **Options Considered:** Copying the whole database (would leak other restaurants) vs exporting one restaurant.
- **Decision:** One file with every record and photo of one restaurant, compressed and locked with a passphrase (AES-256-GCM, scrypt). IDs and the QR secret are kept, so invoices, history and QR signatures stay identical. Bank details are re-encrypted with the new machine's key. Import is all or nothing and refuses a PC that already has a restaurant.
- **Rationale & Trade-offs:** The two copies do not sync; use one at a time. Printed QR codes contain the web address, so they must be reprinted when the address changes even though their signature stays valid.
- **Verification:** `TC-PORT-02` compares a hash of every table, file, QR token and bank detail.

### ADR-116: Local PC install, offline mode and backups
- **Timestamp / Milestone:** 2026-12-24 05:50 IST · M10
- **Decision:** System services on Ubuntu, not Docker, for the restaurant PC (a Docker Compose file is there for hosting). Messages that need the internet wait as "Waiting for internet" and go out when a connection check succeeds. Nightly backups are checked file by file before a restore, and the old data is moved aside, not deleted. The kitchen printer is driven directly over the network; if it is off, the manager is told and service goes on. Updates install only signed releases.
- **Rationale & Trade-offs:** Fewer moving parts to support by phone. Backups stay on the PC until someone copies them; the optional cloud backup from PRD §11 is not built.
- **Verification:** `TC-ONP-01` also runs in a real browser inside a network namespace with no internet. `TC-ONP-02`. The installer, backup, wipe and restore were run in a clean copy. **Not tested: the systemd part, which this build machine does not have, and a physical printer.**

### ADR-117: Translations
- **Timestamp / Milestone:** 2026-12-24 05:55 IST · M11
- **Decision:** English text is the key, so anything untranslated shows in English. Every guest, waiter and kitchen screen is in Hindi and Telugu; a test fails if a new string is missed. The owner's back office has translated menus but English pages.
- **Rationale & Trade-offs:** I wrote the translations. **A native reader should check them.**
- **Verification:** `tests/unit/i18n.test.ts`.

### ADR-118: Privacy gaps closed after re-reading PRD §13
- **Timestamp / Milestone:** 2026-12-24 05:58 IST · M11
- **Decision:** Consultants can open food-safety papers but not payslips. A guest's data can be deleted on request; bills stay for tax but no longer lead to a person. A CCTV notice can be printed.
- **Verification:** `tests/api/privacy.test.ts`.

### ADR-119: A working day ends at 4 AM
- **Timestamp / Milestone:** 2026-12-25 IST · after M11
- **Context:** Shifts, checklists and the till used the calendar date, so everything broke at midnight for restaurants that close later.
- **Decision:** `ctx.workDay()` runs from 4 AM to 4 AM (`dayStartMin`, in Settings). It is used for attendance, order routing, checklists, ticket numbers, daily closing and sales reports. Invoices, the GST summary, expiry dates and licences keep the calendar date. The GST summary goes by invoice date, so after midnight it can differ from the till on purpose.
- **Verification:** the after-midnight cases in `tests/prd`; both API suites were also run with the clock at 1 AM.

### ADR-120: Nothing is pretended outside the demo
- **Timestamp / Milestone:** 2026-12-25 IST · after M11
- **Context:** The mock payment and message adapters were the default everywhere, so a real server accepted pretend payments.
- **Decision:** Mocks work only with `DEMO_MODE=1`. Without a gateway, guests pay the restaurant's own UPI ID and staff confirm it. Without WhatsApp or SMS, messages are listed as not sent, and sign-up is closed.
- **Verification:** `tests/api/production.test.ts` and `scripts/smoke-cloud.sh`.

### ADR-121: One AWS server with Docker Compose and Caddy
- **Timestamp / Milestone:** 2026-12-25 IST · after M11
- **Options Considered:** Vercel (no disk, no long-running process, so the database, live updates and jobs cannot run); ECS with RDS (needs a shared event bus first, and costs more); one EC2 server.
- **Decision:** One EC2 server. Caddy provides https and is the only open door. `TRUST_PROXY` says how many proxies are ours, so the caller's address cannot be forged.
- **Rationale & Trade-offs:** Simple to run and restore. If the server stops, the service stops until it restarts. Growing beyond one server needs Postgres and a shared event bus (ADR-102).
- **Verification:** `scripts/smoke-cloud.sh`, also run in CI.

### ADR-119: Several servers are an option, not the default
- **Timestamp / Milestone:** 2026-12-25 11:30 IST · after M11. Replaces the one-instance limit in ADR-102.
- **Context:** Live updates, rate limits, locks and camera memory lived inside one process.
- **Decision:** `src/server/kv.ts` holds all of it: in memory by default, in Redis when `REDIS_URL` is set. Background jobs run under a lock, so one server does them and another takes over within 15 seconds. `--servers N` adds Postgres, Redis and Caddy load balancing. On Postgres each transaction takes a lock for its restaurant, because the code relies on SQLite running one at a time.
- **Rationale & Trade-offs:** One restaurant should not pay for three databases. If Redis is down, rate limits stop counting and the restaurant keeps working. Backups of the SQLite kind do not apply; `scripts/cloud.sh backup` uses `pg_dump` there.
- **Verification:** `scripts/smoke-scale.mjs`: 12 tables order at once with every tap sent three times, invoice numbers without gaps, one server killed with no failed request.

### ADR-120: Owners sign up with email and a recovery code
- **Timestamp / Milestone:** 2026-12-25 11:40 IST
- **Context:** Nobody could join without us, because there is no SMS provider.
- **Decision:** Email, password and a recovery code shown once. The mobile number is saved for the restaurant only, never on the login.
- **Rationale & Trade-offs:** The email is not checked, because there is no mail service either. The number was not proved: tied to a login, a stranger could register someone else's number and get into the next restaurant that adds that person as staff. `SIGNUP=closed` turns sign-up off.
- **Verification:** `TC-PORT-03`.

### ADR-121: Cameras reach a hosted server through a program in the restaurant
- **Timestamp / Milestone:** 2026-12-25 11:50 IST
- **Options Considered:** Opening router ports (unsafe and beyond most owners); a VPN; a relay for video; running the existing detection on the restaurant's PC.
- **Decision:** The last one. The program asks the server for work every 2 seconds, so nothing has to reach in. It searches only the PC's own network and never tries passwords. Owners pick a brand and the app builds the RTSP link.
- **Rationale & Trade-offs:** Video stays in the restaurant and uses almost no internet, but a PC must stay on. The links per brand come from the makers' usual formats and were not tried on real recorders.
- **Verification:** `TC-CAM-07`; a browser test downloads and runs the program.

### ADR-122: What we chose not to copy from the 32-item list
- **Timestamp / Milestone:** 2026-12-25 12:00 IST
- **Decision:** Scripts and styles use Brotli from the proxy; data answers use the framework's gzip, because Next.js does not let a route send Brotli. Dish search is not debounced, because it never calls the server; it uses React's deferred value. The menu is the only cached data: money is always read fresh.
