# Put HygieneIQ on AWS

One Ubuntu server runs everything, with https. It takes about 30 minutes, most of it waiting.

**Vercel will not work.** This app keeps a database file, photos, live updates and background jobs in one server that is always on. Vercel runs short-lived functions with no disk.

## You need

- An AWS account.
- A domain name you can edit, for example `app.yourname.in`. Phones need https, and https needs a name.

## 1. Create the server

In the AWS console, choose the **Mumbai (ap-south-1)** region, then **EC2**, **Launch instance**:

| Setting | Choose |
|---|---|
| Image | Ubuntu Server 24.04 LTS, 64-bit (x86) |
| Type | `t3.medium` (4 GB memory). For local AI models, `t3.xlarge` (16 GB) |
| Key pair | Create one and keep the file safe |
| Network | Allow SSH from **My IP** only. Allow HTTP and HTTPS from the internet |
| Storage | 30 GB, gp3, **encrypted** |
| Advanced, Metadata version | V2 only |

Then **Elastic IPs**, **Allocate**, and **Associate** it with the server, so the address never changes.

## 2. Point your domain at it

At your domain provider, add an **A record**: name `app`, value the Elastic IP. Wait until this shows that IP:

```bash
nslookup app.yourname.in
```

## 3. Install

Connect with **EC2 Instance Connect** (the Connect button in the console), then:

```bash
git clone https://github.com/sushanthnerella/HygieneIQ.git
```

```bash
cd HygieneIQ && sudo bash scripts/install-cloud.sh app.yourname.in
```

If this code is not in `main` yet, add `-b branch-name` to the first command. The installer checks the DNS record, makes the secret keys, builds, gets the certificate and starts. It is safe to run again.

## 4. Add the first restaurant

```bash
sudo bash scripts/cloud.sh add-restaurant "Restaurant name" "Owner's name" 98xxxxxxxx
```

It prints a login code that works for 10 minutes. The owner opens `https://app.yourname.in/login`, enters their number and the code, then under **Settings**:

1. sets an email and password, so they can sign in without a code next time
2. enters GSTIN, FSSAI number and **UPI ID**

Staff get their codes from the owner: **Staff**, then **Login code** next to the name.

## 5. Protect the data

1. **Copy `APP_SECRET`** from `HygieneIQ/.env` into a password manager. Without it, bank details in a backup cannot be read.
2. The app backs itself up every night at 2 AM into `HygieneIQ/data/backups` and keeps 14. Those copies are on the same disk, so also turn on daily copies of the disk: **EC2**, **Lifecycle Manager**, **EBS snapshot policy**, daily, keep 14.
3. Practise a restore once, before you need it.

## Everyday commands

Run these inside the `HygieneIQ` folder.

| Task | Command |
|---|---|
| Is it healthy? | `sudo bash scripts/cloud.sh status` |
| New login code for a locked-out owner | `sudo bash scripts/cloud.sh login-code 98xxxxxxxx` |
| Back up now | `sudo bash scripts/cloud.sh backup` |
| Restore | `sudo bash scripts/cloud.sh restore data/backups/hygieneiq-....tar.gz` |
| Install a new version | `sudo bash scripts/cloud.sh update` |
| See problems | `sudo bash scripts/cloud.sh logs` |

An update backs up first, and goes back to the old version if the new one does not start.

## A public demo

Use a **separate server**. Everyone can sign in to a demo with the code 123456, and its payments are pretend.

```bash
sudo bash scripts/install-cloud.sh demo.yourname.in --demo
```

## What works before you connect other services

| Service | Until it is connected |
|---|---|
| UPI | Guests pay the restaurant's own UPI ID by QR code. The waiter checks the money arrived and taps **UPI money received** |
| Razorpay | Closes bills by itself. Add its keys to `.env` ([OPERATIONS.md](OPERATIONS.md)), then run the installer again |
| WhatsApp | Guests are not offered it. Reminders and alerts show inside the app. Messages are listed as **Not sent** |
| SMS | None is built in, so public sign-up is closed and you add each restaurant yourself (step 4) |
| Cameras | Off. `--cameras` turns the service on, but a camera needs a public address the server can reach. For cameras on the restaurant's own network, use the local PC version |
| Local AI | Off, and built-in rules are used. `--ai` turns it on; then run `sudo docker compose exec ollama ollama pull gemma3:4b` |

## Limits

- One server, one app container. It has been tested with 100 guests and 10 staff connected at once. Do not put two copies behind a load balancer (ADR-102).
- Behind an AWS load balancer or CloudFront, set `SKIP_DNS_CHECK=1` when installing, and set `TRUST_PROXY` in `docker-compose.yml` to the number of proxies in front. A wrong number breaks the login limits.
