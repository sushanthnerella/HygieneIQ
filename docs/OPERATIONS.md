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

Follow **[DEPLOY_AWS.md](DEPLOY_AWS.md)**. It works on any Ubuntu 24.04 server.

- Run one web container, or several with `--servers N`, which adds Postgres and Redis (ADR-119). Never start a second copy on the SQLite install.
- SQLite is used by default. For Postgres use `--servers N`. Backup and restore work the same way with `scripts/cloud.sh`.
- **Never turn on `DEMO_MODE` where real restaurants are.** It opens every account with one code and makes payments pretend.

## Finding problems

| Question | Where |
|---|---|
| Is it slow, and where? | `/platform`, **Speed**: half and 95% of requests for each route, last hour |
| What failed? | `sudo bash scripts/cloud.sh logs`. Each line is JSON with `route`, `ms`, `requestId` and the error. Phone numbers and table links are never written |
| Every request, not only slow and failed ones? | `LOG_REQUESTS=1` in `.env`, then run the installer again |
| Which database step is slow? | Install with `--tracing`, then `ssh -L 16686:localhost:16686 your-server` and open <http://localhost:16686> |
| Is an outside service down? | `/platform` shows it. After 5 failures in a row calls to it pause for 30 seconds, so guests do not wait |

## The camera link

The owner downloads it from **Cameras** (steps in [USER_GUIDE.md](USER_GUIDE.md#connect-your-cctv-cameras)). It holds a key for that restaurant only. Downloading again stops the old copy. It has been tested on Linux against an RTSP stream; **try it on a Windows PC with a real recorder before you promise it to a customer.**

## Connecting live services

In the demo these are simulated and marked "Simulated". On a real server nothing is pretended: what is not connected is hidden or listed as "Not sent".

| Service | Settings | State |
|---|---|---|
| WhatsApp (Meta Cloud API) | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`; webhook `/api/webhooks/whatsapp`; approved template names under Messages, Wording | Built, not yet run against Meta |
| UPI to your own ID | UPI ID in Settings | Works without a gateway. Staff confirm each payment |
| UPI (Razorpay payment links) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; webhook `/api/webhooks/razorpay`, event `payment_link.paid` | Built, tested against a stand-in server only |
| Instagram | `INSTAGRAM_TOKEN`, `INSTAGRAM_USER_ID` | Built, not yet run against Meta |
| SMS and phone calls | none yet | Not built. The provider is an open decision (PRD §20). Until then owners use email and password, and staff a code from their manager |

## Before real customers use it

1. A CA confirms GST rates, invoice format and payroll rules.
2. A food-safety consultant confirms checklist items, intervals and the readiness points.
3. A native reader checks the Hindi and Telugu wording.
4. Try the cameras in the actual restaurant and compare with staff corrections for a week.
5. Try one real payment, one real WhatsApp bill and one refund.
