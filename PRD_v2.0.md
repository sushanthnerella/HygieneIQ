# HygieneIQ: Restaurant OS, Product Requirements Document

**One system for orders, billing, staff, stock, compliance and AI cameras. Runs as SaaS or on a low-cost PC inside the restaurant.**

| Field | Value |
|---|---|
| Version | **2.0 (draft)**. Replaces [PRD v1.0](PRD_v1.0.md) (compliance-first) and [PRD v0.9](restaurant_hygiene_ai_saas_prd.pdf) (CCTV AI) |
| Date | 23 December 2026 |
| Owner | Founding team |
| Market | India first |
| Companion docs | [Test plan](docs/TEST_PLAN.md) · [Decision log](docs/DECISIONS.md) · [Autonomous build prompt](prompts/BUILD_PROMPT.md) |

> **Disclaimer.** HygieneIQ helps restaurants run operations and stay inspection-ready. It is **not** a food-safety certification, legal, tax or payroll advice, and does not guarantee protection from FSSAI, GST or labour-law action. Tax rates, statutory deductions and FSSAI frequencies in this document are **configurable placeholders** and must be verified by a CA / food-safety consultant before production use.

---

## Contents

1. [Summary](#1-summary)
2. [What changed from v1.0](#2-what-changed-from-v10)
3. [Product principles](#3-product-principles)
4. [Personas](#4-personas)
5. [Module map](#5-module-map)
6. [Module requirements](#6-module-requirements)
   - [6.1 Platform, tenancy and setup](#61-platform-tenancy-and-setup)
   - [6.2 Menu management and AI menu guidance](#62-menu-management-and-ai-menu-guidance)
   - [6.3 QR table ordering (customer)](#63-qr-table-ordering-customer)
   - [6.4 Order routing, waiter app and kitchen display](#64-order-routing-waiter-app-and-kitchen-display)
   - [6.5 Billing, GST and payments](#65-billing-gst-and-payments)
   - [6.6 Feedback and ratings](#66-feedback-and-ratings)
   - [6.7 Messaging hub (WhatsApp, SMS, calls)](#67-messaging-hub-whatsapp-sms-calls)
   - [6.8 Inventory and ingredient expiry](#68-inventory-and-ingredient-expiry)
   - [6.9 Staff: attendance, leave, payroll](#69-staff-attendance-leave-payroll)
   - [6.10 FSSAI compliance core](#610-fssai-compliance-core)
   - [6.11 AI camera monitoring (2–3 low-resolution cameras)](#611-ai-camera-monitoring-23-low-resolution-cameras)
   - [6.12 AI predictions and insights](#612-ai-predictions-and-insights)
   - [6.13 Marketing: Instagram, customer re-engagement](#613-marketing-instagram-customer-re-engagement)
   - [6.14 Tenant onboarding and cloud-to-local portability](#614-tenant-onboarding-and-cloud-to-local-portability)
   - [6.15 Owner dashboard and reports](#615-owner-dashboard-and-reports)
7. [End-to-end journeys](#7-end-to-end-journeys)
8. [Local AI model strategy (Ollama)](#8-local-ai-model-strategy-ollama)
9. [Camera and video constraints](#9-camera-and-video-constraints)
10. [System architecture](#10-system-architecture)
11. [Deployment modes: hosted SaaS and local PC](#11-deployment-modes-hosted-saas-and-local-pc)
12. [Data model](#12-data-model)
13. [Security, privacy and policy compliance](#13-security-privacy-and-policy-compliance)
14. [Non-functional requirements](#14-non-functional-requirements)
15. [Demo requirements](#15-demo-requirements)
16. [Commercial and pricing scope (handled outside product build)](#16-commercial-and-pricing-scope-handled-outside-product-build)
17. [Success metrics](#17-success-metrics)
18. [Release plan](#18-release-plan)
19. [Risks and mitigations](#19-risks-and-mitigations)
20. [Open decisions](#20-open-decisions)
21. [Appendix A: product language](#appendix-a--product-language)
22. [Appendix B: glossary](#appendix-b--glossary)

---

## 1. Summary

HygieneIQ grows from a compliance app into a **complete Restaurant OS** for small and mid-size Indian restaurants:

- **Customers** scan a QR code on the table, browse the menu (with AI suggestions), order, add items, get the bill on their phone or WhatsApp, pay, and rate what they ate.
- **Waiters** get a ringing notification with the table number, confirm the order at the table, serve it, and add items on request.
- **Kitchen** sees orders on a Kitchen Display (KDS) and marks them ready.
- **Owners** get GST-compliant billing, inventory with ingredient expiry, staff attendance/leave/payroll, FSSAI compliance, demand forecasts, Instagram marketing, and a dashboard.
- **AI cameras** (2–3 existing CCTV cameras, low-resolution feeds) show which tables are **vacant, occupied, needing cleaning or clean**, and flag kitchen hygiene issues.
- **Local AI** runs on **Ollama** (Qwen 4B/7B, Gemma 12B), so there are no per-call AI API costs and data stays under our control.

**Deployment focus:** build and verify the complete application first so we can host it as a live SaaS demo/platform and also package the exact same codebase for a single-restaurant local PC (`cloud` or `onprem` mode). Commercial pricing and sales packaging are handled separately outside the software build.

---

## 2. What changed from v1.0

| Area | v1.0 | v2.0 |
|---|---|---|
| Scope | Compliance-first; POS/GST/payroll/ads were excluded | **Full Restaurant OS**: all discussed modules included, delivered in phased releases |
| Ordering | Not included | **QR table ordering, waiter routing with call + notification, KDS, add-items** |
| Billing | GST reminders only | **GST-compliant billing**, web/WhatsApp bill, UPI/cash, daily GST summary (no filing) |
| Staff | Certificates; attendance in Phase 2 | **Attendance, leave and basic payroll with payslips** (statutory items configurable) |
| Marketing | Shareable badge only | **Instagram content generation + scheduling**, opted-in customer re-engagement |
| AI | Cloud multimodal APIs | **Local models via Ollama** (Qwen 4B/7B text, Gemma 3 12B / Qwen2.5-VL vision) |
| Cameras | Edge, HD assumed | **2–3 cameras max, low-resolution (non-HD) substreams** |
| Camera AI | Kitchen hygiene only | + **Table status (vacant / occupied / needs cleaning / clean)** |
| Deployment | SaaS | **Hosted SaaS + single-node local PC deployment** from one codebase (pricing out of scope) |
| Delivery | Human team | Designed to be **built and tested autonomously** from [prompts/BUILD_PROMPT.md](prompts/BUILD_PROMPT.md) |

---

## 3. Product principles

1. **Demoable end to end.** Every module works in the SaaS demo with seed data and **mock** external services (WhatsApp, SMS, calls, payments, Instagram).
2. **One codebase, two deployments.** The same app runs as multi-tenant SaaS or as single-tenant on-prem on a restaurant PC.
3. **Works when the internet is down** (on-prem): ordering, KDS and billing keep running on the restaurant LAN.
4. **Local AI first.** Ollama models are the default; every AI feature has a deterministic fallback so the app works (and tests pass) without a GPU or model.
5. **Human in the loop.** AI suggests; people confirm (orders confirmed by the waiter, AI camera events reviewed, OCR fields confirmed).
6. **No biometrics.** No face recognition, no identity tracking, no individual staff scoring from cameras.
7. **Honest claims.** Low-resolution camera AI has limits, and the UI says so (§9).

---

## 4. Personas

| Persona | Device | Main jobs |
|---|---|---|
| **Diner (customer)** | Own phone, no app install | Scan QR, order, add items, get bill, pay, rate |
| **Waiter / captain** | Staff phone (PWA) | Receive table calls, confirm orders, serve, add items, mark cash payments |
| **Kitchen staff / chef** | KDS tablet or screen | See tickets, mark preparing / ready |
| **Cashier / manager** | PC / tablet | Bills, payments, tables, daily closing, checklists, stock |
| **Owner** | Phone + PC | Dashboard, reports, staff and payroll, compliance, marketing, settings |
| **Food-safety consultant** | PC | Audits, compliance across clients |
| **HygieneIQ admin / installer** | PC | Tenants, trials, on-prem installs, support |

---

## 5. Module map

```mermaid
flowchart TB
  subgraph Front["Front of house"]
    QR["QR ordering"] --> ROUTE["Order routing + waiter app"]
    ROUTE --> KDS["Kitchen display"]
    ROUTE --> BILL["Billing, GST, payments"]
    BILL --> FB["Feedback + ratings"]
  end
  subgraph Back["Back of house"]
    INV["Inventory + ingredient expiry"]
    STAFF["Staff: attendance, leave, payroll"]
    COMP["FSSAI compliance"]
  end
  subgraph AI["AI layer (Ollama + vision)"]
    CAM["Camera AI: tables + hygiene"]
    PRED["Forecasts + menu guidance"]
    DOC["Document / label OCR"]
    MKT["Marketing content"]
  end
  MSG["Messaging hub: WhatsApp, SMS, calls (mock adapters in demo)"]
  DASH["Owner dashboard + reports"]
  KDS --> INV
  CAM --> ROUTE
  CAM --> COMP
  PRED --> INV
  PRED --> STAFF
  DOC --> COMP
  DOC --> INV
  FB --> PRED
  MKT --> MSG
  BILL --> MSG
  ROUTE --> MSG
  Front --> DASH
  Back --> DASH
  AI --> DASH
```

---

## 6. Module requirements

Priority: **P0** = must be in the first demoable build · **P1** = first paid release · **P2** = later.
Test IDs in [docs/TEST_PLAN.md](docs/TEST_PLAN.md) use the same module prefixes.

### 6.1 Platform, tenancy and setup

| ID | Requirement | Pri |
|---|---|---|
| PLT-01 | Multi-tenant: Organisation → Outlet → (Areas, Tables, Cameras, Staff). Every record is tenant-scoped; isolation enforced server-side | P0 |
| PLT-02 | Auth: phone OTP (mocked in demo, fixed code `123456`), plus email+password for admin; roles: Owner, Manager, Cashier, Waiter, Kitchen, Consultant, Platform Admin | P0 |
| PLT-03 | Role-based access per outlet; staff see only their outlet | P0 |
| PLT-04 | Outlet setup wizard: name, address, GSTIN, FSSAI number, tax settings, areas and tables, generate QR codes | P0 |
| PLT-05 | Printable QR sheet per table (PDF); each QR encodes outlet + table + signed token | P0 |
| PLT-06 | Languages: English, Hindi, Telugu (UI strings externalised, i18n) | P1 |
| PLT-07 | Audit log of security-relevant actions (logins, price changes, bill voids, discounts, refunds, role changes) | P0 |
| PLT-08 | Feature flags per tenant/plan (trial, SaaS, on-prem) | P0 |
| PLT-09 | Deployment mode setting: `cloud` (multi-tenant) or `onprem` (single tenant, LAN-first) | P0 |

### 6.2 Menu management and AI menu guidance

| ID | Requirement | Pri |
|---|---|---|
| MENU-01 | Categories, items, price, GST rate/category, veg/non-veg/egg, allergens, spice level, photo, availability toggle | P0 |
| MENU-02 | Variants (half/full, size) and add-ons (extra cheese) with prices | P0 |
| MENU-03 | Time-based menus (breakfast/lunch/dinner) and item out-of-stock (manual + auto from inventory) | P1 |
| MENU-04 | **AI menu guidance for diners:** "Popular here", "Goes well with…" (co-occurrence from past orders), dietary filters | P0 |
| MENU-05 | **AI description writer:** owner enters dish name → local LLM drafts description in EN/HI/TE; owner edits | P1 |
| MENU-06 | **Menu engineering report:** classify items by popularity × margin (Star / Plowhorse / Puzzle / Dog) with suggestions | P1 |
| MENU-07 | Recipe / bill of materials per item (ingredients + quantities) for stock deduction and food cost | P1 |

### 6.3 QR table ordering (customer)

| ID | Requirement | Pri |
|---|---|---|
| QR-01 | Scanning a table QR opens the outlet menu in the browser (no app, no login) and starts or joins a **table session** | P0 |
| QR-02 | Multiple diners at one table share the same session and cart view | P1 |
| QR-03 | Browse, search, filter (veg, allergens), view item details, add to cart with variants/add-ons and notes ("less spicy") | P0 |
| QR-04 | Place order → status shown live: *Placed → Waiter confirming → Preparing → Ready → Served* | P0 |
| QR-05 | **Add more items** to the same table session at any time (new ticket, same bill) | P0 |
| QR-06 | "Call waiter" and "Request bill" buttons | P0 |
| QR-07 | Optional phone number entry (for WhatsApp bill, feedback and offers) with **explicit opt-in checkbox for marketing**, unticked by default | P0 |
| QR-08 | Abuse controls: token validation, session expiry after the bill is closed, rate limits; orders are not sent to the kitchen until **a waiter confirms at the table** (prevents prank orders) | P0 |
| QR-09 | Works on low-end Android phones and slow connections (lightweight pages) | P0 |

### 6.4 Order routing, waiter app and kitchen display

| ID | Requirement | Pri |
|---|---|---|
| ORD-01 | On order placement, **auto-assign a waiter**: (1) waiter assigned to that table/section, else (2) on-shift waiter with the fewest active tables, round-robin tie-break | P0 |
| ORD-02 | Waiter gets a **push notification + ringing alert** in the waiter PWA: "Table 7: new order (3 items)" | P0 |
| ORD-03 | **Phone call alert** (optional, via telephony provider; mocked in demo as a "call" event in the messaging outbox + ringing sound) | P1 |
| ORD-04 | Waiter must **Acknowledge** within N seconds (default 60); otherwise escalate to the next waiter, then to the manager | P0 |
| ORD-05 | Waiter goes to the table, checks the order with the customer, edits if needed, then taps **Confirm** → ticket goes to the kitchen | P0 |
| ORD-06 | Waiter can **add items** for the table from the waiter app (same bill) | P0 |
| ORD-07 | **Kitchen Display (KDS):** tickets by time, with table number, items, notes; states *New → Preparing → Ready*; colour + timer when delayed (configurable SLA) | P0 |
| ORD-08 | "Ready" → waiter notified "Table 7 order ready" → waiter marks **Served** | P0 |
| ORD-09 | Kitchen Order Ticket (KOT) print to a thermal printer (ESC/POS) in on-prem mode; PDF/print view in demo | P1 |
| ORD-10 | Table map view: live table states from orders + camera AI (§6.11) | P0 |
| ORD-11 | Item cancel/void with reason (manager PIN for voids after confirmation); audit logged | P0 |
| ORD-12 | Real-time updates via WebSocket / Server-Sent Events across customer, waiter, KDS and manager screens | P0 |

### 6.5 Billing, GST and payments

| ID | Requirement | Pri |
|---|---|---|
| BILL-01 | Bill generated from all confirmed tickets in a table session; shows items, quantities, rates, discounts, service charge (optional, clearly shown, removable per policy), taxable value, CGST, SGST, total, round-off | P0 |
| BILL-02 | **GST-compliant invoice fields:** restaurant name, address, GSTIN, invoice number (sequential per financial year and outlet), date, HSN/SAC, tax breakup. Tax rates configurable (default placeholder: 5% restaurant service = 2.5% CGST + 2.5% SGST, **verify with CA**) | P0 |
| BILL-03 | Customer sees the bill on the **web page** (same QR session) and can get it on **WhatsApp** (mock in demo) | P0 |
| BILL-04 | Payment methods: **UPI** (dynamic UPI QR / intent link; real gateway such as Razorpay behind an adapter; mock in demo), **cash** and **card** (marked by cashier/waiter) | P0 |
| BILL-05 | Split bill (by items or equal split) | P1 |
| BILL-06 | Discounts (percent/flat, with reason; manager approval above a threshold) | P0 |
| BILL-07 | After payment: session closed, table set to *vacated (needs cleaning)*, feedback request triggered (§6.6) | P0 |
| BILL-08 | Daily closing: sales summary, payment-mode totals, cash reconciliation, **GST summary report** (CSV/PDF) for the accountant. **No GST return filing** | P0 |
| BILL-09 | Takeaway / counter orders (no table) | P1 |
| BILL-10 | Refunds and bill reprints with audit trail | P1 |

### 6.6 Feedback and ratings

| ID | Requirement | Pri |
|---|---|---|
| FB-01 | After payment, customer gets a short feedback link (web + WhatsApp if phone given) listing **only the items they ordered**: rate each 1–5, plus overall, staff and cleanliness, plus a comment | P0 |
| FB-02 | AI sentiment and topic tagging on comments (taste, portion, delay, hygiene, staff) using the local LLM; hygiene complaints create a compliance task | P1 |
| FB-03 | Item rating analytics feed menu engineering (§6.2) and forecasts | P1 |
| FB-04 | Invite **all** customers equally to leave a public Google review (link). **No review gating**: never invite only happy customers (violates Google policy) | P1 |
| FB-05 | Low ratings alert the manager in real time | P0 |

### 6.7 Messaging hub (WhatsApp, SMS, calls)

| ID | Requirement | Pri |
|---|---|---|
| MSG-01 | Single messaging service with **adapters**: `MockAdapter` (default, writes to an **outbox** visible in the demo UI), WhatsApp Business Cloud API / BSP, SMS, voice call | P0 |
| MSG-02 | Message types: bill, order status, feedback request, waiter alerts, compliance reminders, expiry alerts, payslips, marketing (opt-in only), trial/upgrade messages | P0 |
| MSG-03 | Templates with variables and languages; WhatsApp-approved template IDs stored per type | P1 |
| MSG-04 | Consent registry: transactional vs marketing; opt-out ("STOP") honoured immediately | P0 |
| MSG-05 | Delivery status, retries, rate limits; daily digests to reduce message cost | P1 |

### 6.8 Inventory and ingredient expiry

| ID | Requirement | Pri |
|---|---|---|
| INV-01 | Ingredients with unit, current stock, reorder level, cost | P0 |
| INV-02 | Stock-in (purchase) with **batch and expiry date**; add by photo of the label → local vision model extracts name/batch/expiry → user confirms | P0 |
| INV-03 | Automatic stock deduction from confirmed orders using recipes (MENU-07) | P1 |
| INV-04 | Expiry alerts (configurable days before) and a **first-expiry-first-out (FEFO) use-first list** | P0 |
| INV-05 | Low-stock alerts and an AI-suggested purchase list based on forecast (§6.12) | P1 |
| INV-06 | Wastage log (expired, spoiled, returned) with reasons and cost | P1 |
| INV-07 | Item auto-marked unavailable on the menu when a key ingredient runs out | P2 |
| INV-08 | Supplier list and simple purchase orders | P2 |

### 6.9 Staff: attendance, leave, payroll

| ID | Requirement | Pri |
|---|---|---|
| STF-01 | Staff profiles: role, phone, joining date, salary type (monthly/daily/hourly), bank/UPI details (encrypted), food-handler flag | P0 |
| STF-02 | Shifts and section/table assignment (used by order routing) | P0 |
| STF-03 | Attendance: check-in/out from the staff PWA (optionally limited to restaurant Wi-Fi/LAN) or marked by manager. **No face recognition** | P0 |
| STF-04 | Leave types, requests, approval, balances | P0 |
| STF-05 | **Basic payroll:** monthly salary = base pro-rated by paid days + overtime + allowances − advances − unpaid leave − configurable deductions (PF/ESI/PT placeholders, **disabled by default, verify with CA**) | P1 |
| STF-06 | Payslip PDF; send to staff via WhatsApp (mock) | P1 |
| STF-07 | Salary advances and tips/service-charge distribution records | P2 |
| STF-08 | Medical fitness and FoSTaC certificate tracking (shared with §6.10) | P0 |
| STF-09 | Staff analytics are **operational only** (attendance, orders served, average acknowledge time). **Never derived from CCTV** | P0 |

### 6.10 FSSAI compliance core

Carried over from [PRD v1.0 §7](PRD_v1.0.md#7-phase-1-functional-requirements--compliance-core); summary:

| ID | Requirement | Pri |
|---|---|---|
| CMP-01 | Document & expiry tracker (licence, water test, pest control, medical, FoSTaC, fire NOC, trade licence) with OCR from photo and reminders at 60/30/15/7/1 days | P0 |
| CMP-02 | Compliance calendar from versioned templates (frequencies configurable; consultant-verified before production) | P0 |
| CMP-03 | Daily/weekly digital hygiene checklists (≤ 2 min, photo proof, server timestamps, late entries flagged) | P0 |
| CMP-04 | Failed checklist item / hygiene complaint / confirmed camera event → corrective-action task | P0 |
| CMP-05 | Improvement Notice tracker with items, deadlines, evidence and a response pack PDF | P1 |
| CMP-06 | Readiness score (transparent rule-based breakdown, never an "official rating") | P0 |
| CMP-07 | One-tap inspection-ready PDF report | P0 |

### 6.11 AI camera monitoring (2–3 low-resolution cameras)

**Constraint:** at most **3 cameras per outlet**, using **low-resolution, non-HD** feeds (typically the NVR substream: 352×288 to 704×576 / 640×480, 1–15 fps, compressed). See §9 for what is and isn't reliable.

Recommended placement for 3 cameras:

| Camera | View | Uses |
|---|---|---|
| Cam 1 | Dining area (elevated, wide) | **Table status**, occupancy, waiting customers |
| Cam 2 | Kitchen prep / cooking line | Head-cover check (best effort), cleaning-like activity, people count in kitchen |
| Cam 3 | Wash area / storage / back door | Handwash-zone visits, **night-time pest motion**, door left open |

With 2 cameras, drop Cam 3 (its uses become manual checklists).

#### Table status (new)

| ID | Requirement | Pri |
|---|---|---|
| CAM-01 | Owner draws a **polygon per table** on a snapshot from Cam 1 and links it to a table in the system | P0 |
| CAM-02 | Person detection (small YOLO-class model, CPU) every 1–2 s on the low-res frame; persons whose position falls in a table polygon → table **occupied** | P0 |
| CAM-03 | **Table state machine** fusing camera + POS: `vacant_clean → occupied → vacated_needs_cleaning → cleaning → vacant_clean`. Bill paid + no persons for T seconds → `vacated_needs_cleaning` | P0 |
| CAM-04 | **Clean vs not-clean check:** when a table becomes vacant, crop the table region and ask the local vision model (Gemma 3 / Qwen2.5-VL) "Are there plates, cups, food or litter on this table?" → `needs_cleaning` or `clean`. Re-check every N seconds until clean | P0 |
| CAM-05 | Live **table map** for host/manager/waiters: Vacant (clean) / Occupied / Needs cleaning / Cleaning, with time in state | P0 |
| CAM-06 | Alert waiter/busser when a table has been in `needs_cleaning` longer than X minutes, or when people sit at a table with no order placed after Y minutes ("Table 4 seated, no order yet") | P0 |
| CAM-07 | Manual override by staff always wins (marks clean / occupied); overrides are logged and used to measure accuracy | P0 |
| CAM-08 | Metrics: table turnover time, average dining time, cleaning delay | P1 |

#### Kitchen hygiene and camera health

| ID | Requirement | Pri |
|---|---|---|
| CAM-10 | Camera sources: RTSP URL, HTTP MJPEG/snapshot URL, or **video file** (for demo/testing); configurable fps (default 1) | P0 |
| CAM-11 | Motion gate: analyse only when the scene changes | P0 |
| CAM-12 | Camera health: offline, frozen frame, **too dark, blurred, view moved / blocked** (compared to a reference frame) | P0 |
| CAM-13 | Head-cover detection on kitchen persons (**best effort at low res**, labelled *experimental*); results by zone/shift only | P1 |
| CAM-14 | Cleaning-like activity in a zone/time window ("expected vs observed" against the cleaning schedule) | P1 |
| CAM-15 | Night-time pest motion on Cam 3 during closed hours (small-object motion in empty scene); evidence clip/frames for human review | P1 |
| CAM-16 | Handwash-zone visits (person enters wash-zone polygon and stays ≥ N s) | P2 |
| CAM-17 | Event inbox: confirm / dismiss / inconclusive; confirmed → compliance task; reviewed events appear in the inspection report | P0 |
| CAM-18 | Privacy: **no face recognition**; faces blurred in saved evidence frames; evidence retention default 7 days | P0 |

### 6.12 AI predictions and insights

| ID | Requirement | Pri |
|---|---|---|
| AI-01 | **Load forecast:** orders/covers per hour for the next 7 days from order history (seasonal baseline: day-of-week × hour, adjusted for recent trend; holiday/festival flags). Show expected rush hours | P0 |
| AI-02 | **Prep and purchase forecast:** expected item quantities → ingredient needs (via recipes) → suggested purchase list, highlighting near-expiry stock to use first | P1 |
| AI-03 | **Staffing suggestion:** waiters/kitchen staff needed per shift from the forecast | P1 |
| AI-04 | **Menu recommendations** (MENU-04) and menu engineering (MENU-06) | P0 |
| AI-05 | **Ask your data (owner chat):** natural-language questions ("What were my top 5 dishes last week?") answered by the local LLM through **safe, predefined query tools**, never raw SQL generation against the DB | P1 |
| AI-06 | **Daily/weekly owner digest** (WhatsApp/in-app): sales, top items, ratings, issues, expiring stock, compliance due. Numbers always shown with dates/denominators | P1 |
| AI-07 | **Anomaly alerts:** unusual voids/discounts, sudden rating drop, sales dip vs forecast | P2 |
| AI-08 | Forecast accuracy tracked (MAPE) and shown to the owner | P1 |

### 6.13 Marketing: Instagram, customer re-engagement

| ID | Requirement | Pri |
|---|---|---|
| MKT-01 | **Instagram post generator:** pick a dish/offer → local LLM writes caption + hashtags (EN/HI/TE); uses the menu photo; owner edits | P0 |
| MKT-02 | Schedule/publish to Instagram via Meta Graph API adapter (**mock in demo**: post appears in a "Published" feed) | P1 |
| MKT-03 | Boosted ads via Meta Marketing API (budget, audience radius around outlet) | P2 |
| MKT-04 | **Customer re-engagement to opted-in customers only:** "We miss you" after X days, birthday offers, new dish launches, rush-hour-avoidance offers on slow days (from forecast) | P1 |
| MKT-05 | Simple coupon codes redeemable at billing | P1 |
| MKT-06 | Campaign results: sent, redeemed, revenue attributed | P2 |

> Location-based "customer is near the restaurant" pushes need a native app with location permission. WhatsApp can't do this, so it is **out of scope for v2.0**. The SaaS can use time-based and visit-based triggers instead.

### 6.14 Tenant onboarding and cloud-to-local portability

| ID | Requirement | Pri |
|---|---|---|
| PORT-01 | **Self-serve onboarding:** a restaurant owner can sign up on the hosted SaaS and start either with an empty outlet wizard or with pre-loaded sample data | P0 |
| PORT-02 | **Cloud ↔ Local PC migration:** one-command tenant export/import bundle (menus, tables, QR tokens, staff, inventory, compliance docs, and order history) so a hosted SaaS workspace can move cleanly onto a local restaurant PC | P1 |

### 6.15 Owner dashboard and reports

| ID | Requirement | Pri |
|---|---|---|
| DASH-01 | Today: sales, orders, covers, average bill, live tables, pending orders, kitchen delays | P0 |
| DASH-02 | Ratings, top/bottom items, complaints | P0 |
| DASH-03 | Stock alerts, expiring items, compliance readiness, staff on shift | P0 |
| DASH-04 | Forecast vs actual chart; rush hours | P1 |
| DASH-05 | Reports: sales (by day/item/category/payment mode), GST summary, staff attendance, payroll register, wastage, feedback, camera table metrics. CSV + PDF | P1 |
| DASH-06 | Multi-outlet comparison | P2 |

---

## 7. End-to-end journeys

### 7.1 Dine-in: QR to rating (the core demo)

```mermaid
sequenceDiagram
  participant C as Customer phone
  participant S as HygieneIQ
  participant W as Waiter app
  participant K as Kitchen display
  participant M as Messaging (mock WhatsApp)
  C->>S: Scan table QR (Table 7)
  S-->>C: Menu + AI suggestions
  C->>S: Place order (3 items)
  S->>W: Assign waiter: push + ringing "Table 7 new order"
  W->>S: Acknowledge (within 60s, else escalate)
  W->>C: Walks to table, verifies order
  W->>S: Confirm (edits if needed)
  S->>K: Ticket for Table 7
  K->>S: Preparing → Ready
  S->>W: "Table 7 order ready"
  W->>S: Served
  C->>S: Add 1 more item
  S->>W: Notify → confirm → kitchen
  C->>S: Request bill
  S-->>C: GST bill on web page
  S->>M: Bill on WhatsApp (if phone + consent)
  C->>S: Pay via UPI (mock) / waiter marks cash
  S->>M: Feedback link with the items they ordered
  C->>S: Rates dishes
  S->>S: Table → needs cleaning (camera confirms vacant, then clean)
```

### 7.2 Table turnover with camera AI

1. Bill paid → table session closed.
2. Cam 1 sees no persons in the Table 7 polygon for 30 s → state `vacated_needs_cleaning`.
3. Vision model checks the table crop: plates present → stays `needs_cleaning`; waiter/busser alerted after 3 min.
4. Busser clears the table → vision model sees a clear table → `vacant_clean` → host sees it green on the table map.

### 7.3 Morning routine (manager)

Opening checklist (≤ 2 min) → expiring-ingredients list (FEFO) → today's forecast and suggested prep → staff attendance → compliance reminders.

### 7.4 Hosted SaaS to local PC migration

Sign up on hosted SaaS → configure menu, tables, staff and compliance (or explore Demo Bistro) → export tenant bundle (`PORT-02`) → import onto a local restaurant PC (`DEPLOYMENT_MODE=onprem`) so daily operations keep running on the LAN even without internet.

---

## 8. Local AI model strategy (Ollama)

All language and vision AI runs through **Ollama** behind an `AIProvider` interface, with a **deterministic fallback provider** (rules/templates) used when Ollama or a model isn't available (and in unit tests).

| Task | Default model (Ollama tag) | Low-RAM alternative | Notes |
|---|---|---|---|
| Text: descriptions, captions, digest, sentiment, chat tools | `qwen2.5:7b-instruct` (or `qwen3:8b` if available) | `qwen3:4b` / `qwen2.5:3b` | JSON-mode / structured output prompts |
| Vision: table clean/dirty, label/certificate OCR, kitchen frames | `gemma3:12b` (multimodal) | `gemma3:4b` or `qwen2.5vl:7b` / `qwen2.5vl:3b` | Called only on events, not every frame |
| Person detection (frames) | YOLO-class nano model (ONNX, CPU) | Same | Fast on CPU at low res; not an LLM |
| Forecasting | Statistical (seasonal baseline; optional statsmodels/Prophet-lite) | Same | No LLM needed |
| Embeddings (menu search, "goes well with") | Co-occurrence statistics first; `nomic-embed-text` optional | — | Keep simple |

**Model selection rule (for the build agent):** benchmark the available models on the included evaluation fixtures (latency per call + accuracy on table clean/dirty crops, label OCR, sentiment) and record the choice in [docs/DECISIONS.md](docs/DECISIONS.md). Model tags must be configurable via environment variables.

**Hardware guidance (on-prem PC):** 16 GB RAM is needed for `gemma3:12b` on CPU, which is slow (seconds per image). With 8 GB RAM, use the 3–4B models. A cheap GPU (≥ 8 GB VRAM) is optional and makes vision checks much faster.

---

## 9. Camera and video constraints

| Constraint | Design response |
|---|---|
| **Max 3 cameras** per outlet | Placement plan (§6.11); per-camera use-case assignment; system rejects a 4th camera on standard plans |
| **Low resolution (non-HD)**, e.g. 352×288 to 704×576 | Use the substream; crop regions of interest (table polygons, zones) before inference; letterbox, don't upscale aggressively; per-camera **quality score** at setup (brightness, blur, resolution, how many pixels each table occupies) |
| Low fps / compression artefacts / IR at night | Temporal smoothing (state must hold for N consecutive samples), motion gate, separate day/night thresholds |
| Limited CPU on a refurbished PC | 1 fps detection per camera, vision LLM only on state changes, queue with back-pressure |

**What to expect at low resolution (stated honestly in the UI):**

| Use case | Expected reliability at low res |
|---|---|
| Table occupied / vacant | **Good** if each table is at least ~40×40 px in frame |
| Table clean vs needs cleaning | **Moderate**: large items (plates, glasses) are visible, small crumbs aren't. Staff override available |
| People count / kitchen activity | **Good** |
| Cleaning-like activity (mopping) | **Moderate** |
| Head cover / cap | **Best effort**: only when the person is close to the camera |
| Gloves, masks | **Not supported** at low res |
| Pests | **Rats only, best effort**, at night in an empty scene; cockroaches not supported |
| Floor spills | **Not supported** in v2.0 |

The camera setup screen shows a **suitability report** per use case before any detection is enabled.

---

## 10. System architecture

```mermaid
flowchart TB
  subgraph Clients
    CUST["Customer browser (QR)"]
    WAIT["Waiter PWA"]
    KDSS["Kitchen display"]
    ADMIN["Owner / manager web"]
  end
  subgraph App["HygieneIQ app"]
    WEB["Web app + API (Next.js)"]
    RT["Realtime (WebSocket / SSE)"]
    JOBS["Job worker (reminders, forecasts, digests, messages)"]
  end
  subgraph AIsvc["AI services"]
    VIS["Vision service (Python FastAPI): camera readers, motion gate, YOLO person detection, table state, health"]
    OLL["Ollama (Qwen / Gemma)"]
  end
  DB[("Postgres (SQLite allowed for demo / on-prem)")]
  FS[("File storage: photos, PDFs, evidence")]
  MSGA["Messaging adapters: Mock outbox / WhatsApp / SMS / Call"]
  PAY["Payment adapter: Mock / UPI gateway"]
  IG["Instagram adapter: Mock / Meta Graph API"]
  CAMS["2-3 CCTV cameras (low-res RTSP) or demo video files"]

  CUST --> WEB
  WAIT --> WEB
  KDSS --> WEB
  ADMIN --> WEB
  WEB <--> RT
  WEB --> DB
  WEB --> FS
  JOBS --> DB
  JOBS --> MSGA
  WEB --> PAY
  JOBS --> IG
  CAMS --> VIS
  VIS --> OLL
  VIS -->|"table + event updates"| WEB
  WEB --> OLL
```

**Suggested stack (the build agent may change it with an ADR):**

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces (or Turborepo) |
| Web + API | Next.js (App Router, TypeScript), Tailwind, PWA |
| ORM / DB | Prisma; SQLite for demo/on-prem single-node, Postgres for SaaS |
| Realtime | Socket.IO or SSE |
| Jobs | DB-backed queue / cron worker |
| Vision service | Python 3.12, FastAPI, OpenCV, ONNX Runtime (YOLO nano), Ollama HTTP client |
| PDFs | Server-side HTML → PDF (e.g. Playwright print or a PDF library) |
| Tests | Vitest (unit/integration), Playwright (E2E), pytest (vision) |
| Packaging | Docker Compose (app, vision, ollama, db); on-prem install script |

---

## 11. Deployment modes: hosted SaaS and local PC

| | Hosted SaaS (`cloud`) | Local PC (`onprem`) |
|---|---|---|
| Purpose | Live online platform, demos, cloud-hosted restaurants | Single-restaurant PC running on the restaurant LAN |
| Tenancy | Multi-tenant | Single tenant |
| Internet down | Ordering pauses until reconnected | **Ordering, KDS, billing keep working on the restaurant LAN/Wi-Fi**; messages queue and send when back online |
| Customer QR access | Public URL | Restaurant Wi-Fi to the local PC (QR points to the PC's local address / local hostname); optional cloud relay when online |
| AI | Ollama on server (or the fallback provider) | Ollama on the PC |
| Cameras | Demo video streams or cloud-relayed snapshots | Up to 3 low-res cameras directly on the LAN |
| Backup | Managed | Nightly local backup + optional encrypted cloud backup |
| Updates | Continuous | Signed update packages / `git pull` + migrations via the installer script |

**Reference local PC hardware (refurbished):** Intel i5 8th gen or newer (or Ryzen 5), **16 GB RAM**, 256–512 GB SSD, Ubuntu LTS, wired LAN; plus an 80mm thermal receipt printer and an optional tablet for KDS.

---

## 12. Data model

Core entities (all tenant-scoped with `organisation_id` / `outlet_id`):

| Group | Entities |
|---|---|
| Tenancy | Organisation, Outlet, User, Membership(role), FeatureFlag, AuditLog |
| Floor | Area, Table(qr_token, polygon_ref, state), TableSession |
| Menu | Category, MenuItem, Variant, AddOn, Recipe(RecipeLine → Ingredient) |
| Orders | Order(session, source: qr/waiter/counter), Ticket(KOT), OrderItem(status), Assignment(waiter, acknowledged_at, escalations) |
| Billing | Bill(invoice_no, fy, taxes), BillLine, Payment(method, status, ref), Discount, Refund, DailyClosing |
| Customers | Customer(phone, consent_transactional, consent_marketing), Feedback(ItemRating), Coupon |
| Messaging | MessageTemplate, Message(outbox: channel, type, status, payload) |
| Inventory | Ingredient, StockBatch(expiry), StockMovement(in/out/waste), Supplier, PurchaseOrder |
| Staff | Staff, Shift, SectionAssignment, Attendance, LeaveType, LeaveRequest, PayrollRun, Payslip, Advance |
| Compliance | ComplianceTemplate, Obligation, Document, ChecklistTemplate, ChecklistRun, Task, ImprovementNotice, ReadinessSnapshot |
| Camera | Camera(source, role, quality_score), Zone/TablePolygon, CameraHealth, VisionEvent(type, confidence, model, evidence_ref, review), TableStateChange |
| AI | Forecast(hourly), ForecastAccuracy, AIRun(model, prompt_type, latency, fallback_used) |
| Marketing | Campaign, InstagramPost(status), CouponRedemption |
| Portability | TenantExportBundle |

---

## 13. Security, privacy and policy compliance

- **Tenant isolation** on every query and file path; automated tests prove cross-tenant access fails.
- **Customer QR security:** signed table tokens, session expiry, rate limits, waiter confirmation before the kitchen.
- **Payments:** never store card data; UPI/gateway via adapter; webhook signatures verified; amounts computed server-side only.
- **Staff data:** bank details and ID/medical documents encrypted and role-restricted; access logged.
- **India DPDP Act 2023 readiness:** consent for customer phone numbers, purpose-specific use, opt-out, deletion on request, retention limits.
- **WhatsApp policy:** templates for business-initiated messages; marketing only to opted-in customers; honour opt-out.
- **Google reviews:** ask everyone equally, with no gating.
- **Cameras:** no biometrics/face recognition; faces blurred in saved evidence; evidence retention 7 days default; CCTV notice templates for the restaurant; no individual staff scoring from video.
- **Secrets:** environment variables only; nothing committed; on-prem secrets generated at install.
- **Backups and audit logs** for billing (invoice numbers never reused; voids/refunds logged).

---

## 14. Non-functional requirements

| Category | Target |
|---|---|
| Order → waiter notification | ≤ 3 s on LAN / ≤ 5 s on cloud (p95) |
| Waiter confirm → KDS | ≤ 2 s (p95) |
| Customer menu load | ≤ 2.5 s on a 3G-class connection (lightweight page, compressed images) |
| Table state update after a change | ≤ 10 s occupancy; ≤ 60 s clean/dirty check (on CPU) |
| Availability (SaaS) | 99.5% monthly |
| On-prem offline | Core ordering, KDS and billing fully functional without internet |
| Capacity (on-prem PC) | 30 tables, 3 cameras, 10 concurrent staff devices, 100 concurrent customer sessions |
| Data safety | Nightly backup; restore tested |
| Accessibility | Large tap targets; status shown by text + colour |
| Devices | Android 9+ Chrome, iOS Safari latest 2, desktop Chrome/Edge |
| Localisation | EN, HI, TE strings externalised |

---

## 15. Demo requirements

The SaaS must include a **one-click demo**:

1. Seed tenant **"Demo Bistro"**: 12 tables in 2 areas, ~40 menu items with photos (placeholder images allowed), recipes, 25 ingredients (some near expiry), 8 staff with shifts, 90 days of synthetic order history (for forecasts and menu engineering), sample documents and checklists, 3 demo cameras using **bundled low-res sample videos/images** of tables and a kitchen.
2. **Demo control panel**: open customer view for any table (simulated phone frame), waiter view, KDS view and manager view side by side; "simulate customer order", "simulate table vacated", "fast-forward time".
3. **Messaging outbox** screen showing every WhatsApp/SMS/call that *would* be sent (bill, feedback, waiter alerts, compliance reminders, payslips).
4. **Mock payments**: "Pay with UPI" shows a mock UPI screen with success/failure buttons.
5. A scripted **demo walkthrough** document (`docs/DEMO_SCRIPT.md`) that takes ≤ 10 minutes.

---

## 16. Commercial and pricing scope (handled outside product build)

Pricing, subscription tiers, hardware packaging, and sales terms are managed directly by the founder outside the application build. The software itself must **not** hardcode prices, paywalls, or quote/CRM screens; feature toggles (`PLT-08`) remain purely administrative configuration flags.

---

## 17. Operational success metrics

| Metric | Target |
|---|---|
| Orders via QR / total dine-in orders | ≥ 40% in active outlets |
| Waiter acknowledge time (median) | ≤ 45 s |
| Table "needs cleaning" → clean time (median) | ↓ 30% vs first week |
| Feedback response rate | ≥ 15% of paid bills |
| Forecast accuracy (hourly orders, MAPE) | ≤ 30% after 8 weeks of data |
| Compliance readiness ≥ 80 | ≥ 70% of outlets |
| Camera table-state accuracy (vs staff overrides) | ≥ 90% occupied/vacant, ≥ 75% clean/dirty |

---

## 18. Release plan

The build order is designed so that **each milestone is demoable on its own**. The autonomous build prompt follows this order.

| Milestone | Scope | Demo outcome |
|---|---|---|
| **M0** | Monorepo, CI, Docker Compose, docs, seed framework, AI provider interface + fallback | App boots; tests run |
| **M1** | Tenancy, auth, roles, outlet/areas/tables, QR generation, menu admin | Owner sets up restaurant and prints QRs |
| **M2** | QR ordering, waiter assignment + ringing alerts + escalation, waiter confirm, KDS, add items, realtime | **Full order flow demo** |
| **M3** | Billing (GST), web bill, mock UPI/cash, WhatsApp bill (mock), feedback with ordered items, daily closing | QR → paid → rated |
| **M4** | Compliance core (documents + OCR, checklists, tasks, readiness, inspection PDF) | Inspection-ready report |
| **M5** | Inventory, batches/expiry, FEFO, recipes + stock deduction, wastage | Expiry alerts + use-first list |
| **M6** | Staff: shifts, attendance, leave, payroll + payslips | Payslip PDF sent (mock) |
| **M7** | AI: Ollama integration, model benchmark, menu guidance, descriptions, sentiment, forecasts, digest, owner chat (tool-based) | AI features live (or fallback) |
| **M8** | Vision service: camera sources, low-res handling, health, table polygons, table state machine, clean/dirty check, kitchen events, event inbox | Live table map from sample videos |
| **M9** | Marketing (Instagram mock), opted-in re-engagement, coupons; self-serve onboarding & cloud-to-local export/import | Instagram post + tenant export/import demo |
| **M10** | Local PC packaging: single-tenant mode, LAN mode, offline queue, installer, backup/restore | Runs on a PC without internet |
| **M11** | Polish, i18n, demo control panel, demo script, final report | 10-minute demo |

---

## 19. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Scope is very large for a single build | Strict milestone order; each milestone demoable; P2 items deferred |
| Competing with established POS players | Differentiate on all-in-one (orders + compliance + camera AI + local AI), regional languages, offline LAN mode |
| Low-res cameras give poor AI accuracy | Suitability report, honest UI labels, staff overrides, POS-camera fusion, unsupported use cases disabled |
| Local models too slow on a refurbished CPU PC | Small models by default, vision calls only on state changes, optional GPU, deterministic fallback |
| GST / payroll calculation errors | Configurable rates, CA verification, clear disclaimers, no filing |
| WhatsApp/Google/Meta policy violations | Opt-in registry, templates, no review gating, no cold blasts |
| Prank orders via QR | Waiter confirmation before kitchen; signed tokens; rate limits |
| Hardware maintenance on local PCs | Standard refurbished spec, automated backups, clean installer/updater scripts |
| Payment disputes | Server-side amounts, gateway webhooks, audit trail |

---

## 20. Open technical decisions

1. Payment gateway adapter for live UPI after hosting (Razorpay / Cashfree / PhonePe PG).
2. WhatsApp provider (Meta Cloud API directly vs a BSP) and telephony provider for waiter calls (Exotel / Twilio / PWA push-only).
3. Launch city/state (affects GST place of supply, PT, FSSAI templates) and initial regional languages.
4. GPU vs CPU-only profile for local PC deployments.
5. Whether location-based diner notifications ever justify a native customer app in a future version.

---

## Appendix A: product language

| Say | Don't say |
|---|---|
| "Helps you stay inspection-ready" | "Guarantees your licence won't be cancelled" |
| "Table looks clear (AI) — confirm?" | "Table sanitised" |
| "AI-detected, needs review" | "Violation confirmed" |
| "GST summary for your accountant" | "GST filed" |
| "Payroll estimate — verify statutory deductions" | "Statutory compliant payroll" |
| "Rate your meal" (to all customers) | Asking only happy customers for Google reviews |

## Appendix B: glossary

| Term | Meaning |
|---|---|
| KDS | Kitchen Display System: screen showing order tickets to the kitchen |
| KOT | Kitchen Order Ticket |
| FEFO | First-expiry-first-out stock usage |
| Table session | All orders and the bill for one seating at one table |
| Substream | Lower-resolution second video stream provided by most CCTV cameras/NVRs |
| Ollama | Local runtime for open AI models (Qwen, Gemma) |
| Fallback provider | Rule-based implementation used when no AI model is available |
| On-prem | Installed on a PC inside the restaurant |

---

*End of document · PRD v2.0 draft · 23 December 2026*
