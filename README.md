# HygieneIQ Restaurant OS

One system for a restaurant: QR table ordering, waiter alerts, kitchen display, GST bills, stock and expiry, staff and payroll, FSSAI records, camera table status, forecasts and marketing. It runs as a hosted service for many restaurants, or on one PC inside a restaurant without internet.

## Try the demo

```bash
bash scripts/demo.sh
```

Then open <http://localhost:3000/demo>. It needs Node.js 22. Python 3 adds the cameras; [Ollama](https://ollama.com) adds local AI models. Follow the [10-minute walkthrough](docs/DEMO_SCRIPT.md).

## Put it online

Follow **[Put HygieneIQ on AWS](docs/DEPLOY_AWS.md)**: one Ubuntu server, one command, https included. Vercel cannot run it.

## Documents

| Document | What it is for |
|---|---|
| [Build status](docs/BUILD_STATUS.md) | What is done, test results, what is left |
| [Decision log](docs/DECISIONS.md) | Every engineering and AI model decision, with reasons |
| [Build log](docs/BUILD_LOG.md) | What was done, step by step |
| [Running it](docs/OPERATIONS.md) | Local PC install, hosting, backup, live services, checks before launch |
| [PRD test report](docs/PRD_TEST_REPORT.md) | The app checked against the PRD, what was fixed, what is still open |
| [Demo script](docs/DEMO_SCRIPT.md) | 10-minute walkthrough |
| [PRD v2.0](PRD_v2.0.md), [Test plan](docs/TEST_PLAN.md) | The specification |

Earlier drafts: [PRD v1.0](PRD_v1.0.md), [PRD v0.9](restaurant_hygiene_ai_saas_prd.pdf).

## Layout

| Folder | Contents |
|---|---|
| `apps/web` | Web app, API and background jobs (Next.js, Prisma). Business logic is in `src/server/modules` |
| `services/vision` | Camera service (Python, FastAPI, ONNX) |
| `scripts` | Demo, install, backup, restore, update, tests |

## Checks

```bash
bash scripts/check.sh          # lint, types, unit and API tests, vision tests
bash scripts/e2e.sh            # browser tests, each on its own server
sudo bash scripts/offline-check.sh   # a full service cycle with the network removed
bash scripts/prd-check.sh      # acceptance cases written from the PRD
bash scripts/tc-coverage.sh    # which test covers which test-plan case
```

> HygieneIQ helps restaurants stay organised and inspection-ready. It is not a food-safety certification or legal, tax or payroll advice.

User guide for restaurant owners: [docs/USER_GUIDE.md](docs/USER_GUIDE.md), also in the app at `/guide`.
