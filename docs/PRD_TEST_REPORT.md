# Test report: the app against PRD v2.0

First tested 24 December 2026 at commit `b4d2434`. Fixed and tested again 25 December 2026.

## Result

**Ready for a first real restaurant, hosted on AWS or on a local PC**, once the checks in [OPERATIONS.md](OPERATIONS.md) are done. 20 of the 25 problems found are fixed, and so are 9 more that only show on a real server. Five smaller ones are open.

| Check | First test | Now |
|---|---|---|
| Cases written from the PRD | 49 of 87 pass | **92 of 98 pass**, 6 known to be open |
| Unit and API tests | 193 of 193 | 201 of 201 |
| Browser tests | 15 of 15 | 22 of 22 |
| Camera service tests | 26 of 26 | 27 of 27 |
| A day with no internet | Pass | Pass |
| A freshly installed hosted server, checked from outside (here, and on a clean Ubuntu machine in CI) | Not possible | 18 of 18 |
| Known weaknesses in dependencies | 2 high | None |
| Order to waiter screen, 100 guests and 10 staff connected (95 of 100 orders within) | 0.7 s, target 3 s | 0.9 s |
| Confirm to kitchen screen, same load | 0.7 s, target 2 s | 1.0 s |
| Guest menu, first load on regular 3G | 4.2 s, target 2.5 s | Not changed |

Run the PRD cases with `bash scripts/prd-check.sh`, or one group with `bash scripts/prd-check.sh BILL-06`.

## Fixed

The first 12 as agreed, and 8 small ones from the second list that lose money, stock or trust. Each has a test that failed before the fix and passes now.

| # | PRD | What was wrong | Now |
|---|---|---|---|
| 1 | BILL-06 | A waiter can give a 90% discount with no manager PIN | Only confirmed items count, checked again as the bill is made |
| 2 | ORD-11 | A table gets stuck when every item is cancelled | The table can be freed with one tap; a takeaway closes itself; cancelled orders show as cancelled |
| 3 | QR-03 | A dish selling out blocks the whole cart | The dish stays in the cart marked "Not available any more", with a Remove button |
| 4 | QR-08, §13 | The next guest gets the last guest's cart and phone number | A cart with no order ends after 30 idle minutes, or when the camera sees the guests leave |
| 5 | ORD-01, STF-03, CMP-03 | Things break after midnight | A working day now runs until 4 AM (Settings). Shifts, checklists, ticket numbers, the till and sales reports use it |
| 6 | MENU-07, INV-03 | Opening a dish and pressing Save breaks its recipe sizes | Sizes and add-ons keep their identity. The portion can be seen and edited |
| 7 | STF-05 | Payroll pays the wrong amount in five cases | Every day is counted once. People who left are paid to their last day. Hours can be typed in. Final only from the month's last day |
| 8 | ORD-01, ORD-08 | Alerts go to nobody | Marking present checks a person in, absent takes them off. "Ready" goes to someone on shift and moves on if unanswered |
| 9 | STF-03, PLT-02 | One forged header gets past two protections: the "restaurant Wi-Fi only" check-in and the sign-in attempt limit | The real connection address is used. Proven on a running server |
| 10 | BILL-05 | A split bill can be overpaid | Guests see and pay their own share. The manager is told if too much arrives |
| 11 | BILL-08 | Daily closing can be wrong | Future dates are refused. The page warns when a closed day has changed, and the owner can reopen it with a reason |
| 12 | BILL-08 | The GST summary uses the payment date, not the invoice date | Sales go by invoice date, refunds by refund date. **Ask your CA to confirm** |
| 13 | BILL-01 | "Remove service charge" also removes the discount already given | The discount stays |
| 16 | MSG-04 | "STOP ALL", "Stop please" and "opt out" are ignored | Any short message about stopping works |
| 18 | INV-03 | Cancelling two dishes that share a short ingredient puts back more stock than was taken (100 g became 200 g) | Only what was taken goes back |
| 19 | MKT-05 | A one-use coupon works on two open bills | An open bill holds the use. Only the coupon's part is counted |
| 20 | PLT-07 | Discounts given by coupon are not in the audit log | Logged |
| 21 | MENU-03 | A breakfast-only dish is hidden at dinner but can still be ordered, for example from an open page | Refused outside its meal time |
| 23 | QR-07 | Impossible numbers such as 0000000000 are accepted | Indian mobile numbers are checked |
| 25 | BILL-03, §7.1 | A guest who gives a number sees "We will send your bill to …", but the bill is never sent | The bill is sent when it is paid |

## Found while making it ready for real use

Every earlier test ran in demo mode, so none of these had been seen.

| Problem on a real server | Now |
|---|---|
| **A guest could mark their own bill as paid.** Without a payment gateway, the pretend payment screen was used | The guest pays the restaurant's own UPI ID, and staff confirm the money arrived |
| UPI payments could go to a made-up address (`demo@upi`) if the restaurant had not entered its own | No UPI ID, no UPI payment |
| **A login code from the manager or the installer stopped working** as soon as the person typed their number on the login page | The code works |
| Sign-up accepted people who could never get a login code | Closed until an SMS service is connected. You add restaurants with one command |
| Messages were recorded as sent although no service was connected | Listed as "Not sent", and guests are not offered WhatsApp |
| Licence reminders went only to WhatsApp | They also show in the app |
| The hosted version had no automatic backup | Every night, 14 kept |
| A hosted "camera" could be pointed at addresses inside the server's own network | Only public addresses are accepted |
| Containers ran as root, and two dependencies had known weaknesses | Neither |

## Still open

*25 December, later:* 14 (a second outlet) is built. A new fault was found and fixed: **two quick taps on Cash recorded the payment twice** (BILL-04), on every kind of install.

You did not ask for these four, and none of them loses money. 15 to 22 have five cases marked `[STILL OPEN]` in the tests; 24 was measured in a browser.

| # | PRD | What goes wrong |
|---|---|---|
| 15 | MSG-03 | Every message goes out in English. The Hindi and Telugu wording exists but is never chosen |
| 17 | CMP-03 | Closing checks can be ticked off at 8:30 AM as "on time". A missed checklist reminds nobody (PRD v1.0 FR-143, carried over) |
| 22 | AI-05 | "Did ratings drop for any orders last week?" is refused as an attack. Without Ollama, "How much did we make yesterday?" is not understood |
| 24 | QR-09, §14 | The first menu load takes 3.3 s on regular 3G (it was 4.2 s; the target is 2.5 s). The page's shape shows after 1 s |

**Small things:** the guest count on the dashboard is always 2 per QR table, because nobody is asked; camera checkboxes are only 20 px; one Insights colour has low contrast.

## What held up well

- **Tenant isolation:** every staff route that takes an ID was called with another restaurant's records. Nothing was read or changed.
- **Roles:** every staff route refused every role not on its list.
- GST arithmetic, invoice numbers across 1 April, refunds, the 10% discount limit in normal use, and server-side prices.
- Compliance reminders at 60, 30, 15, 7 and 1 days, the readiness score and the inspection PDF.
- Review link identical for 1 star and 5 stars. Marketing goes only to opted-in guests.
- A full day of service with no internet.

## Not tested

| What | Why |
|---|---|
| Real CCTV over RTSP, and whether mopping is recognised (CAM-14) | No camera or footage here. No existing test covers them either |
| Live WhatsApp, Razorpay, Instagram | No accounts. Only stand-in servers were used |
| Ollama models | Everything ran on the built-in rules. The benchmark in ADR-101 was not repeated |
| Postgres, the PC installer as a service, a real printer, iPhone Safari | Not available, or not run this time |
| Hindi and Telugu quality, GST and payroll rules, food-safety intervals | These need a native reader, a CA and a food-safety consultant |
