# HygieneIQ — Restaurant OS

**One system for QR ordering, waiter routing, Kitchen Display (KDS), GST billing, staff & payroll, stock expiry, FSSAI compliance, and low-res AI camera monitoring.**

Runs from a single codebase as a **hosted multi-tenant SaaS** or offline-first on a **local restaurant PC**, powered by local AI models via **Ollama** (with deterministic fallbacks).

## Key Documents

| Document | Purpose |
|---|---|
| **[PRD v2.0](PRD_v2.0.md)** | **Active specification**: Full Restaurant OS, 2–3 non-HD camera AI (table status + hygiene), local Ollama models, SaaS + local PC deployment |
| **[Test Plan](docs/TEST_PLAN.md)** | Unit, integration, vision, offline resilience, and Playwright E2E test cases (`TC-*`) + milestone exit gates |
| **[Decision Log](docs/DECISIONS.md)** | Baseline ADRs (`ADR-001`–`ADR-007`) + section for autonomous build decisions (`ADR-101+`) |
| **[Scheduled Build Prompt](prompts/BUILD_PROMPT.md)** | Ready-to-paste autonomous build & test prompt for Claude Opus (resumable across session limits via `docs/BUILD_STATUS.md`) |
| [PRD v1.0](PRD_v1.0.md) | Earlier draft (compliance-first scope) |
| [PRD v0.9 (PDF)](restaurant_hygiene_ai_saas_prd.pdf) | Original CCTV hygiene monitoring concept |

> HygieneIQ is an operational platform and is not a food-safety certification, legal, tax, or statutory payroll opinion.
