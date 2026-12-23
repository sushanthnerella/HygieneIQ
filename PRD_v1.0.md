# HygieneIQ — Product Requirements Document

**Keeps your restaurant FSSAI-ready, every day.**

| Field | Value |
|---|---|
| Product | HygieneIQ: FSSAI compliance and hygiene app for restaurants, with optional AI camera monitoring |
| Version | **1.0 (draft)**, replaces v0.9 ([restaurant_hygiene_ai_saas_prd.pdf](restaurant_hygiene_ai_saas_prd.pdf)) |
| Date | 23 December 2026 |
| Owner | Founding team |
| Market | India first (FSSAI-regulated food businesses) |
| Status | Draft for review |

> **Disclaimer.** HygieneIQ helps food businesses stay organised and inspection-ready. It is **not** a food-safety certification, legal advice, or a guarantee against FSSAI enforcement action. Regulatory references in this document must be verified with a qualified food-safety consultant or lawyer before they are used in the product or in marketing.

---

## Contents

1. [Summary](#1-summary)
2. [What changed from v0.9](#2-what-changed-from-v09)
3. [Problem](#3-problem)
4. [Goals and non-goals](#4-goals-and-non-goals)
5. [Target customers and personas](#5-target-customers-and-personas)
6. [Scope and phased roadmap](#6-scope-and-phased-roadmap)
7. [Phase 1 functional requirements: compliance core](#7-phase-1-functional-requirements--compliance-core)
8. [Phase 2 functional requirements: kitchen team](#8-phase-2-functional-requirements--kitchen-team)
9. [Phase 3 functional requirements: AI camera monitoring](#9-phase-3-functional-requirements--ai-camera-monitoring)
10. [Key user journeys](#10-key-user-journeys)
11. [Compliance content model](#11-compliance-content-model)
12. [AI features](#12-ai-features)
13. [System architecture](#13-system-architecture)
14. [Data model](#14-data-model)
15. [Security, privacy and governance](#15-security-privacy-and-governance)
16. [Non-functional requirements](#16-non-functional-requirements)
17. [Success metrics](#17-success-metrics)
18. [Pricing and packaging](#18-pricing-and-packaging)
19. [Go-to-market](#19-go-to-market)
20. [Lean budget plan (₹0 hardware)](#20-lean-budget-plan-0-hardware)
21. [Risks and mitigations](#21-risks-and-mitigations)
22. [Open decisions](#22-open-decisions)
23. [Phase 1 acceptance criteria](#23-phase-1-acceptance-criteria)
24. [Appendix A: product language](#appendix-a--product-language)
25. [Appendix B: features we will not build](#appendix-b--features-we-will-not-build)

---

## 1. Summary

Restaurants in India risk FSSAI **Improvement Notices, licence suspension and cancellation**. The visible hygiene problems (pests, dirty kitchens, staff without caps or gloves) are only part of the cause. A large share comes from **missed paperwork and deadlines**: expired licences, missing staff medical certificates, absent water-test reports, unrecorded pest-control visits, no trained food-safety supervisor, and Improvement Notices that aren't acted on in time.

HygieneIQ is a **mobile-first web app plus WhatsApp assistant** that:

1. Tracks every compliance document and deadline, and reminds the owner before anything lapses.
2. Replaces paper hygiene registers with 2-minute daily digital checklists that carry photo proof.
3. Tracks ingredient expiry and staff certificates.
4. Turns an Improvement Notice into a tracked action plan.
5. Produces an **"inspection-ready" report** in one tap.
6. Later adds **AI CCTV monitoring** (PPE, pests, cleaning activity) as a premium add-on, with its evidence feeding the same report.

**Positioning:** *"HygieneIQ keeps your restaurant FSSAI-ready, every day."*

---

## 2. What changed from v0.9

| Area | v0.9 | v1.0 |
|---|---|---|
| Core product | AI CCTV hygiene monitoring | **FSSAI compliance and hygiene app**. CCTV AI moves to Phase 3 as a premium add-on. |
| Hardware | Cloud analytics plus edge connector | **₹0 hardware for Phases 1–2.** Phase 3 starts with no new hardware (footage exported to USB, spare PC or old phone). Customers fund any box later. |
| First AI | Video models (soiling, cleaning) | **Document AI**: read expiry dates and details from photos of certificates and labels |
| MVP detections (Phase 3) | Visible soiling, cleaning activity | **PPE, handwash at sink, night-time pests, cleaning activity.** Soiling only after validation on each camera. |
| Notifications | In-app, email later | **WhatsApp first**, plus in-app |
| Client | Desktop browser, tablet | **Mobile-first PWA**, regional languages |
| Pricing | Per outlet/camera, high-touch | **Low-cost subscription** for small restaurants (indicative ₹299–999 per outlet per month) |
| Scope discipline | — | Explicit **"will not build"** list: GST billing, payroll, POS/ordering, ads |

---

## 3. Problem

### 3.1 How FSSAI enforcement typically escalates

```mermaid
flowchart LR
  A["Inspection / sampling by Food Safety Officer"] --> B["Non-compliance found"]
  B --> C["Improvement Notice with deadline"]
  C -->|"fixed in time"| D["Closed"]
  C -->|"not fixed"| E["Licence suspension"]
  E -->|"show-cause, still not fixed"| F["Licence cancellation"]
```

(Reference: Food Safety and Standards Act, 2006, Section 32. Verify the current procedure with counsel.)

### 3.2 Common root causes

| Root cause | Paperwork or visible? | Addressed in |
|---|---|---|
| Licence renewal missed / wrong licence category | Paperwork | Phase 1 |
| Staff medical fitness certificates missing or expired | Paperwork | Phase 1 |
| Potable water test reports missing | Paperwork | Phase 1 |
| Pest-control contract / visit records missing | Paperwork | Phase 1 |
| No trained / certified Food Safety Supervisor (FoSTaC) | Paperwork | Phase 1 |
| Cleaning, temperature and hygiene registers not kept | Paperwork + practice | Phase 1 |
| Expired ingredients in storage | Practice | Phase 1 |
| Improvement Notice deadlines missed | Paperwork | Phase 1 |
| Pests seen on premises | Visible | Phase 1 (checklist), Phase 3 (camera AI) |
| Staff without cap, gloves or apron | Visible | Phase 1 (checklist), Phase 3 (camera AI) |
| Dirty premises / no cleaning | Visible | Phase 1 (checklist), Phase 3 (camera AI) |
| Food or water lab sample fails | Lab result | **Out of scope**: the product can record results and remind about re-testing, but cannot make a test pass |

### 3.3 Why existing approaches fail

- Paper registers get lost, are filled in retroactively, and can't be searched.
- Owners keep deadlines in their heads or on WhatsApp chats.
- POS and accounting tools (Petpooja, Tally, etc.) don't cover food-safety compliance.
- Consultants are expensive and only visit occasionally.

---

## 4. Goals and non-goals

### Goals

- **G1.** No compliance document or deadline is missed without a warning: reminders reach the owner at least 30 days in advance.
- **G2.** Daily hygiene registers take **≤ 2 minutes** on a phone, with photo proof.
- **G3.** An owner can produce a complete **inspection-ready report in one tap**.
- **G4.** Improvement Notices are tracked to closure with evidence before the deadline.
- **G5.** Usable by non-technical staff in **English, Hindi and at least one South Indian language** at launch.
- **G6.** Affordable for a single small restaurant, and runs with **₹0 hardware**.
- **G7 (Phase 3).** Optional camera AI adds reviewable hygiene evidence without making false claims.

### Non-goals

- Certifying food safety, or guaranteeing protection from FSSAI action.
- Filing on the FSSAI FoSCoS portal on the user's behalf (Phase 1). We prepare documents and remind the user; they submit.
- GST billing, accounting, payroll calculation, POS / ordering / menu systems, or advertising (see [Appendix B](#appendix-b--features-we-will-not-build)).
- Face recognition, identity matching, emotion analysis, or ranking individual staff from CCTV.
- Making employment or disciplinary decisions.

---

## 5. Target customers and personas

### Ideal first customers

1. **Small independent restaurants, cafés and bakeries** (1 outlet, 5–25 staff) that keep paper registers.
2. **Cloud kitchens**: many outlets, standard layouts, pressure from delivery-platform ratings.
3. **Small chains / franchisees (2–10 outlets)** facing franchise audits.

### Personas

| Persona | Needs | Key actions |
|---|---|---|
| **Owner** | Peace of mind, no licence trouble, low cost | Sees readiness score, gets WhatsApp reminders, downloads inspection report |
| **Outlet / kitchen manager** | Quick daily routine, clear to-dos | Completes checklists, uploads documents, tracks fixes |
| **Kitchen staff** | Simple, fast, their own language | Ticks checklist items, sends photos via WhatsApp |
| **Food-safety consultant** (channel partner) | Manage many client restaurants | Multi-client view, audits, notice handling |
| **Platform admin** (us) | Onboarding, support, templates | Manages compliance templates, tenants, billing |

---

## 6. Scope and phased roadmap

```mermaid
flowchart LR
  P1["Phase 1: Compliance core (0 hardware, ~6-8 weeks)"] --> P2["Phase 2: Kitchen team"]
  P2 --> P3["Phase 3: AI camera monitoring (premium)"]
  P3 --> P4["Phase 4: Integrations and forecasting"]
```

| Phase | Theme | Included | Exit condition |
|---|---|---|---|
| **1** | Never get in trouble with FSSAI | Document and expiry tracker; compliance calendar (FSSAI, plus GST, trade licence, fire NOC as reminders only); staff register with medical/FoSTaC certificates; ingredient expiry tracking; daily/weekly digital hygiene checklists; Improvement Notice tracker; inspection-ready PDF; readiness score; WhatsApp reminders and photo uploads; document AI (photo → fields) | 10+ restaurants use it weekly; at least 3 paying |
| **2** | Run the kitchen team better | Simple attendance and leave; hygiene-related review alerts (Google / Zomato); shareable "HygieneIQ Ready" badge; multi-outlet dashboard; consultant multi-client view | 50+ paying outlets; monthly churn under 5% |
| **3** | AI kitchen monitoring (paid add-on) | CCTV AI for PPE, handwash, night-time pests and cleaning activity; review inbox; evidence linked into the inspection report; camera health | Detections meet the quality gates (§9.4) on pilot sites; positive unit economics |
| **4** | Integrations and intelligence | POS integration (read-only sales data), rush-hour forecasting to plan staffing and cleaning; payroll/HR tool integrations; consultant marketplace | Driven by customer demand |

---

## 7. Phase 1 functional requirements: compliance core

Priority: **P0** = required for Phase 1 launch, **P1** = early follow-up, **P2** = later.

### 7.1 Account and setup

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-101 | Sign up with phone number + OTP (email optional) | P0 | Owner can create an account in under 2 minutes |
| FR-102 | Create organisation and outlet(s): name, address, FSSAI licence/registration number, licence category, kitchen type | P0 | Outlet created with its compliance template applied automatically |
| FR-103 | Guided onboarding wizard that asks which documents exist and when they expire | P0 | Owner sees an initial readiness score at the end of the wizard |
| FR-104 | Invite users by phone with roles (Owner, Manager, Staff, Consultant, Read-only) | P0 | Invited user sees only the outlets they are assigned to |
| FR-105 | Language selection: English, Hindi, Telugu at launch; Tamil, Kannada, Marathi next | P0 / P1 | All Phase 1 screens and WhatsApp messages localised |

### 7.2 Document and expiry tracker

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-110 | Upload documents by photo, PDF or WhatsApp | P0 | Document stored, linked to outlet and type |
| FR-111 | **Document AI** extracts type, holder name, issue date, expiry date, number | P0 | User confirms or edits the extracted fields before saving; every field stays editable |
| FR-112 | Expiry reminders by WhatsApp and in-app, at 60/30/15/7/1 days (configurable) | P0 | Reminder sent at each threshold; a missed expiry raises a red alert |
| FR-113 | Document library per outlet with status: valid, expiring soon, expired, missing | P0 | Filterable list; missing required documents shown clearly |
| FR-114 | Version history: renewed documents replace old ones and history is kept | P1 | Old versions viewable with dates |

### 7.3 Compliance calendar

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-120 | Calendar of recurring obligations from templates (licence renewal, water testing, pest control, medical checks, training renewal) | P0 | Generated automatically from the outlet profile |
| FR-121 | Non-FSSAI reminders (GST filing dates, trade licence, fire NOC, shop & establishment) as **reminders only**, with no filing or calculation | P1 | User can enable or disable each type |
| FR-122 | Custom reminders | P0 | User can add one-off or recurring items |

### 7.4 Staff register

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-130 | Staff list: name, role, phone (optional), joining date, food-handler flag | P0 | Staff added manually or in bulk |
| FR-131 | Per-staff medical fitness certificate tracking, with expiry reminders | P0 | Dashboard shows staff with missing or expired certificates |
| FR-132 | FoSTaC / Food Safety Supervisor certificate tracking; warns if the outlet has no valid supervisor, or too few for its number of food handlers (ratio configurable) | P0 | Warning appears on the readiness score |
| FR-133 | Staff personal and medical documents visible only to Owner/Manager | P0 | Access control enforced and logged |

### 7.5 Daily and weekly hygiene checklists

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-140 | Template checklists: opening, closing, cleaning schedule, cold-storage temperature log, pest check, personal hygiene check | P0 | Templates in all supported languages |
| FR-141 | Complete a checklist on a phone in ≤ 2 minutes, with tick, value entry (e.g. temperature) and photo per item | P0 | Measured median completion time ≤ 2 min in pilot |
| FR-142 | Timestamp and user recorded for every entry; photos stamped with capture time; **no back-dating** (late entries flagged as late) | P0 | Audit trail visible in the report |
| FR-143 | Missed checklist → WhatsApp nudge to the manager, then escalation to the owner | P0 | Configurable times |
| FR-144 | Failed item (e.g. fridge above limit, pest seen) creates a corrective-action task | P0 | Task with owner, due time, closure photo |
| FR-145 | Custom checklists and items | P1 | Owner can edit templates per outlet |

### 7.6 Ingredient expiry tracking (lightweight; not full inventory)

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-150 | Add item by photo of the label; AI reads product name, batch, use-by / best-before date | P0 | User confirms the extracted data |
| FR-151 | Expiry alerts (e.g. 3 days before, on the day) and a "use first" list following first-expiry-first-out (FEFO) | P0 | Daily WhatsApp summary of items expiring soon |
| FR-152 | Mark item as used, discarded (with reason) or moved | P1 | Discard log available for the report |
| FR-153 | Prepared food / opened pack labels with discard-by time | P2 | Printable or handwritten label guidance |

### 7.7 Improvement Notice tracker

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-160 | Record a notice: photo of the notice, date, issuing officer, deadline | P0 | AI pre-fills fields from the photo; user confirms |
| FR-161 | Break the notice into items, each with owner, due date, status, before/after photos | P0 | Progress bar towards the deadline |
| FR-162 | Escalating reminders as the deadline approaches | P0 | Daily reminders in the last 7 days |
| FR-163 | Generate a **compliance response pack** (PDF) with evidence for each item | P0 | One-tap export |

### 7.8 Readiness score and inspection report

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-170 | **Readiness score** (0–100, plus green/amber/red) from documents, staff certificates, checklist completion, open tasks and notices; always shows *what is missing* | P0 | Score breakdown is transparent and explainable; never presented as an official rating |
| FR-171 | **Inspection-ready report** (PDF): licence, documents, staff certificates, last N days of checklists, pest-control and water-test records, open/closed tasks | P0 | Generated in under 30 seconds; shareable via WhatsApp |
| FR-172 | Report section headings aligned to FSSAI hygiene requirements (Schedule 4 categories, verified by a consultant) | P1 | Consultant sign-off on mapping |
| FR-173 | Audit log of all changes and document views | P0 | Visible to the Owner |

### 7.9 WhatsApp assistant

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| FR-180 | Outbound reminders and alerts via the WhatsApp Business API (approved templates) | P0 | Delivery status tracked |
| FR-181 | Inbound: staff send a photo → bot asks "what is this?" (quick-reply buttons) → files it | P1 | Files correctly tagged ≥ 90% of the time after confirmation |
| FR-182 | Deep link from a WhatsApp message to the exact task or checklist (short-lived, signed link) | P0 | One tap opens the right screen |
| FR-183 | Fallback to SMS / in-app if WhatsApp fails | P1 | — |

---

## 8. Phase 2 functional requirements: kitchen team

| ID | Requirement | Priority | Notes |
|---|---|---|---|
| FR-201 | Simple attendance (check-in/out by phone, or marked by manager) | P1 | No salary calculation |
| FR-202 | Leave requests and approvals; monthly attendance export (CSV) for an external payroll tool | P1 | **No payroll calculation**, PF or ESI |
| FR-203 | Alerts on hygiene-related customer reviews (e.g. "cockroach", "stale", "food poisoning") from Google Business Profile and other sources available through official APIs | P1 | Create a corrective-action task from a review |
| FR-204 | "HygieneIQ Ready" shareable badge / image for Instagram, Google and delivery listings, shown only while the readiness score is above a threshold | P2 | Wording reviewed to avoid implying certification |
| FR-205 | Multi-outlet dashboard: compare readiness, overdue items, notices | P1 | For chains and franchisees |
| FR-206 | Consultant workspace: manage many client restaurants, run audits, add findings | P1 | Channel-partner feature |
| FR-207 | Monthly owner digest on WhatsApp (AI-written summary with numbers) | P2 | Always shows counts and date ranges |

---

## 9. Phase 3 functional requirements: AI camera monitoring

The paid add-on. It reuses existing CCTV and starts with **no new hardware**.

### 9.1 Detection catalogue

| Use case | What it may detect | What it must not claim | Status |
|---|---|---|---|
| **PPE** (head cover, gloves, apron) | People in the prep zone appearing without the configured PPE | Identity; individual blame | Phase 3 MVP |
| **Handwash at sink** | Person at the handwash zone, with dwell time, before entering prep | That hands are clean | Phase 3 MVP |
| **Night-time pests** | Rodent / cockroach-like movement during closed hours | Infestation level, or species with certainty | Phase 3 MVP |
| **Cleaning-like activity** | Mopping / wiping / sweeping pattern in a zone and time window | That cleaning was effective | Phase 3 MVP; also feeds checklists ("expected vs observed") |
| Bin lid open / fridge or cold-room door open | Object state + duration | Temperature safety | Phase 3.1 |
| Visible spill / debris | Change vs a clean reference frame | Contamination | Only after validation on each camera |

**Rules:** no face recognition; faces are blurred in stored evidence; analytics are reported by **zone and shift only**, never by named individual.

### 9.2 Requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-301 | Connector software runs on an existing PC, an old Android device, or a low-cost mini PC; pulls the camera's low-resolution substream (RTSP) | P0 |
| FR-302 | Analyse only on motion; sample frames at a low rate; upload only events and short clips | P0 |
| FR-303 | Camera health: offline, **blocked, moved, blurred or fogged** | P0 |
| FR-304 | Event inbox: confirm / dismiss / inconclusive; confirmed → corrective-action task (same task system as Phase 1) | P0 |
| FR-305 | Every event stores model version, confidence, camera, zone and evidence pointer | P0 |
| FR-306 | Confirmed events and "cleaning observed" evidence appear in the inspection report, labelled *AI-detected, human-reviewed* | P0 |
| FR-307 | Expected-vs-observed: a scheduled cleaning with no cleaning-like activity observed → "missed task" event | P1 |
| FR-308 | Face blurring before evidence leaves the site | P0 |
| FR-309 | Repeat detections grouped into one incident (no alert floods) | P0 |

### 9.3 Approach

- **Model cascade:** motion gate → small detectors (YOLO-class, INT8, ONNX) → tracker, zone and time rules → optional cloud verification (larger model / VLM) on candidates only.
- **ML lifecycle:** versioned datasets, labelling (CVAT / Label Studio), golden test sets per use case, shadow mode, then canary, then rollout with rollback; drift monitoring on image quality and event rates.

### 9.4 Quality gates before a detection goes live (per use case)

- Event-level precision ≥ 85% on held-out pilot footage.
- ≤ 1 false alert per camera per day (the "alert budget").
- Recall measured with a **staged-event protocol** (deliberate test scenarios during the pilot) plus random weekly audits.
- Results broken down by lighting, time of day and camera.

---

## 10. Key user journeys

### 10.1 Onboarding (target: under 15 minutes)

1. Owner signs up with phone OTP and picks a language.
2. Enters outlet details and FSSAI licence number; the licence photo is read by document AI.
3. Wizard: "Do you have these?" (water test, pest control, medical certificates, FoSTaC…) → upload or mark missing.
4. Adds staff (bulk paste or one by one).
5. Sees the **readiness score** and the top 3 things to fix.
6. Turns on WhatsApp reminders and invites the manager.

### 10.2 Daily routine (manager)

1. 9:00 WhatsApp: "Opening checklist due" → deep link.
2. Ticks items, enters fridge temperature, adds photos (≤ 2 min).
3. Fridge above limit → task auto-created → fixed → closure photo.
4. 22:30 closing checklist; missed? → nudge → owner escalation.

### 10.3 Inspector arrives

1. Owner taps **"Inspection report"** → PDF in under 30 seconds.
2. Shares it on WhatsApp / shows it on the phone; originals available in the document library.

### 10.4 Improvement Notice received

1. Owner photographs the notice → AI pre-fills it → items created.
2. Each item assigned with due dates; reminders escalate near the deadline.
3. Before/after photos attached → **compliance response pack** exported.

---

## 11. Compliance content model

Compliance requirements are stored as **versioned, configurable templates**, not hard-coded, so they can be updated when rules change and reviewed by consultants.

| Template item (examples) | Default frequency* | Applies to |
|---|---|---|
| FSSAI licence / registration renewal | Per licence validity (1–5 years); reminders before expiry | All outlets |
| Food handler medical fitness certificate | Annually | Each food handler |
| Food Safety Supervisor (FoSTaC) certificate | Per certificate validity; required supervisor ratio | Outlet |
| Potable water test report (accredited lab) | Periodic (e.g. every 6 months) | Outlet |
| Pest-control service visits | Per contract (e.g. monthly) | Outlet |
| Cleaning schedule / register | Daily | Outlet |
| Cold-storage temperature log | Daily / per shift | Outlet |
| Equipment maintenance / calibration | Per schedule | Outlet |
| Non-FSSAI reminders: GST filing, trade licence, fire NOC, shop & establishment | Per authority / state | Optional |

\* **All frequencies and ratios are placeholders and must be verified by a food-safety consultant** for the licence category and state before launch. Templates carry a `source`, `version` and `last_reviewed_at`.

---

## 12. AI features

| Feature | Phase | How | Guardrails |
|---|---|---|---|
| Document AI (certificates, licences, notices, food labels) | 1 | Vision/OCR model or multimodal LLM API → structured fields | User always confirms; confidence shown; original image kept |
| WhatsApp photo classification | 1 | Multimodal model suggests the document type | Quick-reply confirmation |
| Readiness score | 1 | Rule-based, transparent weights (not ML) | Breakdown always visible; never called "official" |
| Plain-language guidance | 1–2 | LLM explains a requirement in the user's language from curated content | Grounded only in reviewed templates; shows a "verify with consultant" note |
| Review hygiene alerts | 2 | Keyword + small classifier on reviews | Human decides on action |
| Monthly digest | 2 | LLM summary over the tenant's own data | Numbers shown with denominators |
| CCTV hygiene detections | 3 | Model cascade (§9.3) | Human review; no biometrics |

**Cost control:** call AI only on user actions (uploads), cache results, use small/cheap models first, and add per-tenant monthly AI limits by plan.

---

## 13. System architecture

### 13.1 Phases 1–2 (low-cost, serverless)

```mermaid
flowchart TB
  U["Owner / Manager / Staff (mobile PWA)"] --> API["API service (serverless container)"]
  WA["WhatsApp Business API"] <--> WH["Webhook service"]
  WH --> API
  API --> DB[("Postgres (row-level tenant isolation)")]
  API --> OBJ[("Object storage: documents, photos")]
  API --> AI["Document AI (vision / multimodal API)"]
  SCH["Scheduler (reminders, escalations)"] --> API
  API --> PDF["Report generator (PDF)"]
  API --> NOTIF["Notification service: WhatsApp, SMS, in-app"]
```

| Layer | Suggested choice (non-binding) | Why |
|---|---|---|
| Frontend | Next.js / React **PWA**, i18n | Installable on phones, no app-store delay |
| Backend | Node.js (NestJS) or Python (FastAPI) on a serverless container platform | Scales to zero, so near-zero cost at low usage |
| Database | Managed Postgres with row-level security (or Firestore if going all-serverless) | Strong tenant isolation |
| Storage | Object storage in an India region, signed short-lived URLs | Data residency, secure sharing |
| Messaging | WhatsApp Business API via Meta Cloud API or a BSP (Gupshup, Interakt, etc.) | Primary channel in India |
| Scheduling | Managed cron / task queue | Reminders and escalations |
| AI | Multimodal LLM / OCR API | Pay per use, no GPUs |
| Auth | Phone OTP | Owners and staff don't use email/passwords |
| Hosting region | India (e.g. Mumbai / Delhi) | DPDP readiness, latency |

### 13.2 Phase 3 (camera AI) additions

```mermaid
flowchart LR
  CAM["Existing CCTV / NVR"] --> CON["Connector: spare PC / old Android / mini PC"]
  CON -->|"motion-gated frames + short clips, outbound TLS only"| ING["Ingestion API"]
  ING --> Q["Queue"]
  Q --> VER["Cloud inference / verification workers"]
  VER --> EVT["Event + incident service"]
  EVT --> TASK["Same task + report system as Phase 1"]
```

- Outbound-only connections; no camera ports exposed to the internet.
- Connector and model updates are signed; staged rollout.
- Inference moves gradually from the cloud onto the connector as hardware allows, to reduce cloud cost.

---

## 14. Data model

| Entity | Key fields |
|---|---|
| Organisation | id, name, plan, status, created_at |
| Outlet | id, org_id, name, address, state, fssai_number, licence_category, timezone |
| User | id, phone, name, language |
| Membership | user_id, org_id, outlet_ids, role |
| ComplianceTemplate | id, version, jurisdiction, licence_category, items[], source, last_reviewed_at |
| Obligation | id, outlet_id, template_item_id, due_at, recurrence, status |
| Document | id, outlet_id, type, holder (staff_id?), number, issue_date, expiry_date, file_ref, extracted_fields, confirmed_by, version |
| Staff | id, outlet_id, name, role, food_handler, joined_at, status |
| Checklist / ChecklistTemplate | id, outlet_id, type, schedule, items[] |
| ChecklistRun | id, checklist_id, started_by, completed_at, late, entries[] (value, photo_ref, timestamp) |
| InventoryItem | id, outlet_id, name, batch, expiry_date, label_photo_ref, status |
| Task (corrective action) | id, outlet_id, source (checklist / notice / review / ai_event), title, assignee, due_at, status, before/after photo refs |
| ImprovementNotice | id, outlet_id, issued_at, officer, deadline, photo_ref, items[], status |
| ReadinessSnapshot | id, outlet_id, score, breakdown, computed_at |
| Reminder / Notification | id, target_user, channel, template, scheduled_at, status |
| Report | id, outlet_id, type, period, file_ref, generated_by |
| AuditLog | id, org_id, actor_id, action, target, timestamp |
| *(Phase 2)* Attendance, LeaveRequest, ReviewAlert | — |
| *(Phase 3)* Camera, Connector, Zone, DetectionPolicy, Event, Incident, Evidence, Review, ModelVersion, CameraHealthIncident | As in v0.9 Appendix A, plus Incident / ModelVersion / CameraHealthIncident |

---

## 15. Security, privacy and governance

- **Tenant isolation** on every query, file path, report and background job (Postgres RLS / per-tenant storage prefixes).
- **Sensitive data:** staff medical certificates and ID documents are personal data. Restrict them to Owner/Manager, encrypt at rest, log every view, and allow deletion when staff leave.
- **India DPDP Act 2023 readiness:** notice and consent flows (including staff data entered by the employer), purpose limitation, retention limits, data-principal requests (access / correction / deletion), breach response process. Legal review required.
- **Data residency:** primary storage in an India region.
- **Access:** phone OTP, session expiry, role-based access, re-authentication for exports.
- **Evidence integrity:** timestamps from the server, photo hashes, late entries flagged, no silent edits (edit history kept).
- **Camera AI (Phase 3):** no biometrics; faces blurred at source; support staff see diagnostics, not footage; customers are responsible for CCTV signage and staff notice, with templates we provide.
- **Backups, incident runbook, dependency patching** from day one.

---

## 16. Non-functional requirements

| Category | Target |
|---|---|
| Availability | 99.5% monthly (Phases 1–2) |
| Performance | App screens load in < 2 s on 4G mid-range Android; report in < 30 s |
| Offline tolerance | Checklists can be filled offline and sync later (timestamp kept, flagged if delayed) |
| Reminder reliability | ≥ 99% of scheduled reminders sent within 5 minutes of schedule |
| Localisation | All user-facing text translatable; launch in EN / HI / TE |
| Accessibility | Large tap targets, icons + text (not colour alone), works for low-literacy users |
| Device support | Android 9+ Chrome, iOS Safari (latest 2), desktop Chrome / Edge |
| Cost | Infrastructure ≤ ₹30 per outlet per month at 100+ outlets (target; measure) |

---

## 17. Success metrics

| Metric | Definition | Phase 1 target |
|---|---|---|
| **North star: Weekly ready outlets** | Outlets with readiness ≥ 80 and at least 5 checklist days in the week | Growth week over week |
| Activation | Outlet completes onboarding + uploads ≥ 5 documents in 7 days | ≥ 60% of sign-ups |
| Checklist adherence | Completed / scheduled checklists | ≥ 80% |
| Missed expiries | Documents that expired without renewal action | Trending to 0 |
| Notice closure on time | Improvement Notice items closed before the deadline | ≥ 90% |
| Retention | Monthly logo churn | < 5% |
| Paid conversion | Trial → paid | ≥ 20% |
| *(Phase 3)* Event precision, false alerts per camera per day, cost per camera | As in §9.4 | — |

---

## 18. Pricing and packaging

Indicative only. Validate with 10–20 restaurant owners before publishing.

| Plan | For | Indicative price | Includes |
|---|---|---|---|
| **Free** | Try-out | ₹0 | 1 outlet, document tracker (limited documents), in-app reminders |
| **Basic** | Single restaurant | ~₹299/month | Full compliance core, WhatsApp reminders, checklists, inspection report |
| **Pro** | Busy restaurant / cloud kitchen | ~₹699–999/month | + ingredient expiry, Improvement Notice tracker, attendance/leave, review alerts, more AI usage |
| **Multi-outlet** | Chains / franchises | Per outlet, volume discount | + portfolio dashboard, consultant access |
| **AI Camera add-on** (Phase 3) | Any plan | Per camera / month + one-time setup (customer funds any hardware) | CCTV detections, review inbox, evidence in reports |

Annual prepay discount. Consultant / partner revenue share.

---

## 19. Go-to-market

1. **Design partners (free):** 5–10 local restaurants, cafés and cloud kitchens from your personal network.
2. **Channel partners:** food-safety consultants and FoSTaC trainers (they already visit restaurants), CA firms that handle restaurant GST, CCTV installers (Phase 3).
3. **Restaurant associations** (e.g. NRAI chapters, local hotel/restaurant associations): demos and group offers.
4. **Content in regional languages:** short videos on "how to stay FSSAI-ready", WhatsApp-shareable checklists.
5. **Referral:** one free month per referred outlet.

---

## 20. Lean budget plan (₹0 hardware)

| Step | What | Cost |
|---|---|---|
| 1 | Build the Phase 1 PWA + WhatsApp reminders | Your time; hosting on free tiers / startup credits |
| 2 | Pilot with 5–10 friendly restaurants for free; collect feedback | ₹0 |
| 3 | Start charging Basic / Pro | Revenue |
| 4 | Apply to startup credit programs (Google for Startups, AWS Activate, Microsoft for Startups) | ₹0 |
| 5 | **Phase 3 validation without hardware:** restaurants export a few days of NVR footage to USB → label and train on your laptop / free Kaggle or Colab GPUs → show owners a "what we found" report | ₹0 |
| 6 | Phase 3 live pilot on the restaurant's spare PC, an old Android phone, or your laptop on site | ₹0–5k |
| 7 | Paying camera customers fund their own box (setup fee or bundled into the subscription) | Customer-funded |

**Watch-outs:** WhatsApp Business API charges per conversation (budget for this, and batch reminders into daily digests); AI API costs (use limits and caching).

---

## 21. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Regulatory content wrong or outdated | Customer harm, liability | Consultant-reviewed, versioned templates; disclaimers; `last_reviewed_at` shown |
| Users expect a "licence guarantee" | Misuse, disputes | Careful wording (Appendix A), terms of service, onboarding message |
| Low daily engagement | Churn | WhatsApp-first, ≤ 2-minute checklists, escalations, owner digest |
| Staff fill registers falsely | Weak evidence | Server timestamps, photo proof, late flags, (Phase 3) camera cross-check |
| WhatsApp costs grow | Margin | Daily digests, in-app first for low-priority items, plan limits |
| Scope creep (POS, GST, payroll, ads) | Founder bandwidth, losing focus | Explicit "will not build" list (Appendix B); integrations later |
| Competitors add compliance features | Pressure on differentiation | Depth in FSSAI, regional languages, consultant channel, camera AI moat |
| Personal data breach (medical / ID documents) | Legal, reputational | Encryption, RLS, least privilege, audit logs, DPDP process |
| Camera AI false alerts (Phase 3) | Alert fatigue | Quality gates (§9.4), human review, incident grouping |

---

## 22. Open decisions

1. Launch city / state and languages (affects templates and state-specific licences).
2. Backend stack and cloud provider; Postgres vs Firestore.
3. WhatsApp provider: Meta Cloud API directly, or a BSP.
4. Which food-safety consultant(s) will review the compliance templates?
5. Free plan limits and final pricing after owner interviews.
6. Is a native Android app needed later, or is the PWA enough?
7. Phase 3 first design partner and connector form factor (spare PC vs old Android).

---

## 23. Phase 1 acceptance criteria

- [ ] An owner can sign up with phone OTP, create an outlet and reach a readiness score in < 15 minutes.
- [ ] Uploading a licence / certificate photo pre-fills type and expiry date; the user can confirm or edit.
- [ ] Expiry reminders are delivered on WhatsApp at the configured thresholds.
- [ ] Staff medical and FoSTaC certificate gaps are visible on the dashboard and in the score.
- [ ] Daily checklists can be completed on a mid-range Android phone in ≤ 2 minutes, including offline.
- [ ] Failed checklist items create tasks; missed checklists escalate to the owner.
- [ ] Ingredient labels can be added by photo, with expiry alerts and a FEFO list.
- [ ] An Improvement Notice can be recorded, broken into items, tracked, and exported as a response pack.
- [ ] The inspection-ready PDF is generated in < 30 seconds with all sections.
- [ ] Users of one organisation cannot access another organisation's data (tested).
- [ ] Staff personal / medical documents are visible only to authorised roles, and every view is logged.
- [ ] Compliance templates have been reviewed by a qualified food-safety consultant.
- [ ] UI and WhatsApp messages are available in English, Hindi and Telugu.

---

## Appendix A: product language

| Say | Don't say |
|---|---|
| "Helps you stay inspection-ready" | "Guarantees your licence won't be cancelled" |
| "Readiness score (internal guide)" | "FSSAI rating" / "Certified hygienic" |
| "Document expiring in 15 days" | "You are compliant" |
| "AI-detected, human-reviewed" | "Violation confirmed" (before review) |
| "Cleaning-like activity observed" | "Cleaning completed" |
| "Verify with your food-safety consultant" | Presenting templates as legal advice |

## Appendix B: features we will not build

| Request | Decision | Alternative |
|---|---|---|
| GST billing / filing | ❌ Not building | GST due-date **reminders only**; integrate with accounting / POS later |
| Payroll (salary, PF, ESI) | ❌ Not building | Attendance / leave export to existing payroll tools |
| POS, menu, online ordering | ❌ Not building | Read-only POS integration in Phase 4 (for forecasting) |
| Instagram / social ads | ❌ Not building | Shareable "HygieneIQ Ready" badge (Phase 2) |
| Full inventory / purchasing | ❌ Not building | Lightweight ingredient-expiry tracking only |
| Demand / load forecasting | ⏳ Phase 4 | Needs POS data; used to plan staffing and cleaning |

---

*End of document · PRD v1.0 draft · 23 December 2026*
