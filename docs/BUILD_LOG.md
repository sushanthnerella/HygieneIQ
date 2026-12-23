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
