# Running HygieneIQ

## On a restaurant's own PC

Ubuntu 24.04, 16 GB RAM, wired to the restaurant's router. Copy this repository to the PC, then:

```bash
sudo bash scripts/install-onprem.sh
```

It creates the settings and keys, builds the app, starts it as a service, and asks for the restaurant's name and the owner's number. Afterwards:

| Task | Command |
|---|---|
| Bring in a restaurant from the hosted version | `bash scripts/import-tenant.sh file.hiq` |
| Install and measure the AI models | `bash scripts/ollama-setup.sh` |
| Back up now (also runs every night at 2 AM, keeps 14) | `sudo bash scripts/backup.sh` |
| Restore a backup | `sudo bash scripts/restore.sh file.tar.gz` |
| Update to a signed release | `sudo bash scripts/update.sh` |
| See problems | `journalctl -u hygieneiq -u hygieneiq-vision` |

- **Give the PC a fixed address** in the router. The printed QR codes contain it.
- **Keep a copy of `APP_SECRET`** from `.env` somewhere safe. Without it, bank details and camera passwords in a backup cannot be read.
- **Copy backups off the PC** (USB drive or another computer). They are not sent anywhere.
- Kitchen printer: enter its address under Settings, Stock, cameras and attendance.

## Hosted, for many restaurants

`docker compose up --build` starts the web app, camera service and Ollama. Copy `.env.example` to `.env` first and set `APP_SECRET`, `VISION_SHARED_SECRET` and `PUBLIC_URL` (https).

- Run **one** web instance. Live updates and jobs are held in that process (ADR-102).
- SQLite works for a small number of restaurants. For Postgres run `DATABASE_URL=postgresql://... bash scripts/postgres-schema.sh`, then build and start with the same address.
- Put a proxy with https in front, and do not let it buffer `/api/stream` or `/api/c/stream`.
- **Leave `DEMO_MODE` off** wherever real restaurants are.

## Connecting live services

Until these are set, the feature is simulated and marked "Simulated" on screen.

| Service | Settings | State |
|---|---|---|
| WhatsApp (Meta Cloud API) | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`; webhook `/api/webhooks/whatsapp`; approved template names under Messages, Wording | Built, not yet run against Meta |
| UPI (Razorpay payment links) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; webhook `/api/webhooks/razorpay`, event `payment_link.paid` | Built, tested against a stand-in server only |
| Instagram | `INSTAGRAM_TOKEN`, `INSTAGRAM_USER_ID` | Built, not yet run against Meta |
| SMS and phone calls | none yet | Simulated only. The provider is an open decision (PRD §20). Until then staff sign in with a code from their manager |

## Before real customers use it

1. A CA confirms GST rates, invoice format and payroll rules.
2. A food-safety consultant confirms checklist items, intervals and the readiness points.
3. A native reader checks the Hindi and Telugu wording.
4. Try the cameras in the actual restaurant and compare with staff corrections for a week.
5. Try one real payment, one real WhatsApp bill and one refund.
