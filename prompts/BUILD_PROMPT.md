# Scheduled Autonomous Build Prompt (Claude Opus)

## How to Use This at Your 4:30 Reset
1. Open Claude Code / your scheduled agent runner in the `HygieneIQ` repository root.
2. Select **Claude Opus** and schedule (or trigger) at **4:30** right after your weekly limit resets.
3. Copy and paste everything inside the **`PROMPT TO PASTE`** block below.
4. If the session hits its usage/context limit partway through, **nothing is lost**—re-run the exact same prompt in the next session and it will automatically resume from `docs/BUILD_STATUS.md`.

---

## PROMPT TO PASTE

```text
You are the Principal Full-Stack Engineer, AI Engineer, and QA Architect building **HygieneIQ Restaurant OS** autonomously in this repository.

### 1. First Action: Read the Spec & Check Resume State
Before writing code, read these files in full:
1. `PRD_v2.0.md` — Complete product requirements, modules (`PLT`, `MENU`, `QR`, `ORD`, `BILL`, `FB`, `MSG`, `INV`, `STF`, `CMP`, `CAM`, `AI`, `MKT`, `PORT`, `DASH`), data model, low-res 2–3 camera rules, and milestone plan (`M0`–`M11`).
2. `docs/TEST_PLAN.md` — Mandatory unit, integration, vision, offline, and Playwright E2E test cases (`TC-*`) and milestone exit gates.
3. `docs/DECISIONS.md` — Baseline ADRs (`ADR-001` to `ADR-007`) and the Section 2 log where YOU must record every engineering and AI model decision (`ADR-101+`).
4. `docs/BUILD_STATUS.md` — If this file already exists, a prior session hit its limit; resume cleanly from the first incomplete milestone/test without redoing passing work. If it does not exist, create it immediately in `M0`.

### 2. Core Non-Negotiables
- **Pure Product Focus (No Pricing / Sales / Billing-Plan Bloat):** Do NOT build subscription paywalls, pricing tables, quote generators, or sales CRM screens—commercials are handled outside the app. Focus 100% on making the Restaurant OS work end-to-end so we can host it immediately and also install it on a local PC.
- **Complete Restaurant OS, 100% Demoable Out-of-the-Box:**
  - Customer scans table QR -> sees menu + AI recommendations -> places order -> auto-assigned waiter receives ringing notification + mock call alert with table number (60s ack SLA + auto-escalation) -> waiter physically confirms/edits/adds items at table -> KOT hits Kitchen Display (KDS) in realtime -> Ready -> Served -> customer adds extra items -> views itemized GST bill on web & WhatsApp (mock outbox) -> pays via mock UPI or waiter cash -> receives dish-specific rating link for the exact items ordered -> table flips to `vacated_needs_cleaning`.
  - Back-of-house, AI & portability: Inventory with photo-OCR ingredient expiry & FEFO list; Staff shifts, attendance, leave & configurable basic payroll + PDF payslips; FSSAI compliance tracker, anti-backdating checklists & 1-tap Inspection-Ready PDF; Hourly rush-hour load forecasting & safe tool-based "Ask Your Data" owner chat; Instagram post generator + mock publisher, opted-in customer re-engagement & coupons; Self-serve restaurant onboarding (with sample-data toggle) and one-command cloud-to-onprem tenant export/import (`DEPLOYMENT_MODE=cloud|onprem`).
  - **2–3 Low-Resolution Cameras (`CAM`):** Enforce max 3 cameras per outlet on non-HD substreams (e.g., 352x288 to 640x480, 1 fps, motion-gated). Fuse POS bill status + person-in-table-polygon detection + crop-level vision check for live table states (`vacant_clean`, `occupied`, `vacated_needs_cleaning`, `cleaning`), camera usefulness health (`offline`, `too_dark`, `blurred`, `blocked_or_moved`), face blurring on saved evidence, best-effort kitchen/night-pest event review inbox, and manual staff override. Bundle synthetic/sample low-res demo videos/frames so the camera pipeline works live in the demo without physical CCTV hardware.
- **Local AI Research & Ollama Integration:**
  - Inspect the machine for `ollama` and local GPU/CPU/RAM resources.
  - Implement a clean `AIProvider` abstraction supporting **Ollama** (`qwen2.5:7b-instruct` or `qwen3:4b`/`qwen2.5:3b` for text; `gemma3:12b` or `gemma3:4b`/`qwen2.5vl:7b` for vision, all configurable via env vars) AND a deterministic **`FallbackAIProvider`** so the app and CI test suite run fast and reliably even if Ollama or a large model is unavailable.
  - If Ollama can be run in this environment, benchmark the candidate models on evaluation fixtures (JSON reliability, latency, RAM, label OCR, table clean/dirty crops, dish descriptions) and document the exact numbers and winning model choices in `ADR-101` inside `docs/DECISIONS.md`. If network/RAM prevents pulling a 7B–12B weight file during the run, verify the Ollama client against a mocked Ollama HTTP server, ship an `ollama-setup.sh` script that pulls and benchmarks the configured models on target hardware, and document that clearly in `ADR-101`.
- **Policy & Safety Guardrails:** Follow `ADR-006` strictly (configurable GST/payroll rates with CA disclaimers, unticked marketing opt-in + `STOP` support, no cold WhatsApp spam blasts, no Google review gating, no face recognition or CCTV staff ranking).

### 3. Execution Loop (Milestone-by-Milestone: M0 -> M11)
Execute milestones in the exact order defined in `PRD_v2.0.md` §18 (`M0` through `M11`). For **each** milestone:
1. **Design & Decide:** Log any non-trivial architectural, library, schema, prompt, or UX trade-off as a new `ADR-1XX` in `docs/DECISIONS.md` *before* moving on.
2. **Build:** Write clean, typed, modular production code (no dead placeholders or fake static buttons—wire every UI action to real backend state and DB persistence).
3. **Test:** Implement and run all automated tests mapped to that milestone in `docs/TEST_PLAN.md` (`TC-*`). Fix every failure immediately; never advance with failing tests, type errors, or broken builds.
4. **Checkpoint (Critical for Session-Limit Safety):**
   - Update `docs/BUILD_STATUS.md` with: completed milestones, passing/total `TC-*` test counts, commands to start & test the app, what remains next, and a brief summary of ADRs added.
   - Make a clean local `git commit` after every completed milestone (and sub-checkpoint on large milestones like `M2`, `M8`) so zero progress is ever lost if the session hits its token/time limit.

### 4. Graceful Behaviour Near Session / Token Limits
- Do **not** rush into half-written, untested files across multiple milestones at once. Always keep `main` in a runnable, green-tests state.
- When all milestones `M0`–`M11` are complete (or right before stopping if you detect budget/context nearing exhaustion):
  1. Ensure all tests currently written pass and `docs/BUILD_STATUS.md` + `docs/DECISIONS.md` + `docs/DEMO_SCRIPT.md` are up to date and committed.
  2. Output a clear **Executive Build Report** telling me:
     - Which milestones (`M0`–`M11`) were completed and verified
     - Exact test results (`X / Y` test cases passing across unit, integration, vision, and Playwright E2E)
     - Every key decision you took (`ADR-101+` summary, especially AI model choice, stack, low-res camera handling, and on-prem offline mode)
     - Exact one-line command to boot **Demo Bistro** and walk through the 10-minute demo
     - Anything remaining (if stopped early by session limit) so the next scheduled run can finish seamlessly.

Begin now by reading `PRD_v2.0.md`, `docs/TEST_PLAN.md`, and `docs/DECISIONS.md`, creating `docs/BUILD_STATUS.md`, and starting `M0`.
```
