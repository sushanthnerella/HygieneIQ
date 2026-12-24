# Test report: the app against PRD v2.0

24 December 2026. App version tested: commit `b4d2434` (branch `claude/optimistic-cannon-02kn5j`). No app code was changed.

## Result

**The main flow works, but the app is not ready for a real restaurant.** 25 things need fixing. Twelve of them can lose money, block a table or an order, pay staff wrongly, or show one guest's details to another.

| Check | Result |
|---|---|
| Existing tests: unit, API, vision, browser, offline | 235 of 235 pass |
| New cases written from the PRD | **49 of 87 pass, 38 fail** |
| Lint, types, production build | Pass |
| One-command demo (`scripts/demo.sh`) | Starts. Data matches PRD §15 |
| Order to waiter screen, 100 guests and 10 staff connected | 0.7 s (95th percentile), target 3 s |
| Confirm to kitchen screen, same load | 0.7 s, target 2 s |
| Guest menu, first load | 2.0 s on fast 3G, **4.2 s on regular 3G**, target 2.5 s |
| Accessibility (WCAG A and AA, 13 screens) | 1 contrast problem, on Insights |
| Docker images, never built before | Both build and run together, with one limit noted below |

The new cases were aimed at places that looked weak: edge cases, midnight, money and misuse. So 38 of 87 is not a failure rate for the whole app.

Run them with `bash scripts/prd-check.sh`, or one group with `bash scripts/prd-check.sh BILL-06`. Cases for open problems fail on purpose, and are kept out of the normal CI run. Paths below are inside `apps/web/src/server/`.

## Fix before real use

| # | PRD | What goes wrong | Where | Suggested fix |
|---|---|---|---|---|
| 1 | BILL-06 | **A waiter can give a 90% discount with no manager PIN.** The limit is worked out on all orders, including rejected ones. Add a ₹9,000 order, reject it, then take ₹900 off a ₹1,000 bill | `modules/billing.ts:97` | Count only confirmed, active items, inside the billing transaction |
| 2 | ORD-11 | **A table gets stuck when every item is cancelled.** The bill says "nothing to bill", the map says "unpaid bill", and the table cannot be removed. The only way out is a made-up sale. The guest and staff also still see "being prepared" | `modules/cameras.ts:137`, `modules/orders.ts:78` | Count only orders with active items. Close the session when none are left. Show the order as cancelled |
| 3 | QR-03 | **A dish selling out blocks the whole cart.** The dish disappears from the cart, but every order attempt answers "Gulab Jamun is sold out". The guest cannot remove it | `modules/orders.ts:86` and `:135` | Return the sold-out line so it can be shown and removed, or drop it with a message |
| 4 | QR-08, §13 | **The next guest gets the last guest's cart and phone number.** If someone scans, enters a number and leaves, the session never ends. The later guest's order updates and feedback link go to the first guest's WhatsApp | `modules/orders.ts:45` | End sessions with no order after a set time, and when the camera marks the table clean |
| 5 | ORD-01, STF-03, CMP-03 | **Things break after midnight.** Waiters on shift stop getting orders, staff cannot check out, and last night's closing checklist counts for the new day | `modules/alerts.ts:20`, `modules/staff.ts:83`, `modules/compliance.ts:122` | Use a business day with a changeover hour, such as 5 AM, everywhere a day is needed |
| 6 | MENU-07, INV-03 | **Opening a dish and pressing Save breaks its recipe sizes.** "Family pack" went from 2.6 portions to 1. Stock, food cost and buying advice are then wrong. Orders already on tables are affected too | `modules/menu.ts:34`, `app/app/menu/page.tsx` | Update sizes in place and keep their IDs. Show the portion size in the form |
| 7 | STF-05 | **Payroll pays the wrong amount in five cases.** Unpaid leave also marked absent is deducted twice. Paid leave marked absent is deducted. Staff who left mid-month get no payslip. Hourly staff marked present by a manager get ₹0. A full month can be made final on the 5th | `modules/people.ts:105` to `:155` | Count each day once, with leave first. Include people who worked in the month. Ask for hours. Block "final" until the month ends |
| 8 | ORD-01, ORD-08 | **Alerts go to nobody.** A waiter the manager marked present gets no orders. "Order ready" goes to a waiter who has already checked out | `modules/people.ts` (`PUT /attendance`), `modules/orders.ts:311` | Marking present should check the person in. Send "ready" to someone on shift, and escalate it like new orders |
| 9 | STF-03, PLT-02 | **One forged header gets past two protections:** the "restaurant Wi-Fi only" check-in and the sign-in attempt limit. Confirmed on the running server | `api/index.ts:25` | Trust `X-Forwarded-For` only from your own proxy, and read the last address, not the first |
| 10 | BILL-05 | **A split bill can be overpaid.** The guest's phone still offers the full amount while shares are being collected. The test took ₹1,575 for a ₹1,050 bill, with no warning | `modules/billing.ts:199` | Cancel other open payments when one starts, and alert the manager on overpayment |
| 11 | BILL-08 | **Daily closing can be wrong.** A future date can be closed. Cash taken after closing is left out, and the day cannot be closed again | `modules/billing.ts:360` | Refuse future dates. Let the owner reopen a day, with an audit entry |
| 12 | BILL-08 | **The GST summary uses the payment date, not the invoice date.** A bill made at 23:50 on 31 December and paid at 00:10 shows up in January | `modules/billing.ts:339` | Use the invoice date for GST and the payment date for cash. **Ask your CA to confirm** |

## Fix next

| # | PRD | What goes wrong | Where |
|---|---|---|---|
| 13 | BILL-01 | "Remove service charge" also removes the discount already given | `modules/billing.ts:61` |
| 14 | PLT-01 | There is no way to add a second outlet to an organisation. Signing up again is refused | `modules/portability.ts:18` |
| 15 | MSG-03 | Every message goes out in English. The Hindi and Telugu wording exists but is never chosen | `messaging/index.ts:17` |
| 16 | MSG-04 | "STOP ALL", "Stop please" and "opt out" are ignored. Only the single words "stop" and "unsubscribe" work, plus their Hindi and Telugu forms | `messaging/index.ts:78` |
| 17 | CMP-03 | Closing checks can be ticked off at 8:30 AM as "on time". A missed checklist reminds nobody (PRD v1.0 FR-143, carried over) | `modules/compliance.ts:138` |
| 18 | INV-03 | Cancelling two dishes that share a short ingredient puts back more stock than was taken (100 g became 200 g) | `modules/inventory.ts:57` |
| 19 | MKT-05 | A one-use coupon works on two open bills. Coupon results also count the manager's own discount | `modules/marketing.ts:22` and `:31` |
| 20 | PLT-07 | Discounts given by coupon are not in the audit log | `modules/billing.ts:88` |
| 21 | MENU-03 | A breakfast-only dish is hidden at dinner but can still be ordered, for example from an open page | `modules/orders.ts:34` |
| 22 | AI-05 | "Did ratings drop for any orders last week?" is refused as an attack. Without Ollama, "How much did we make yesterday?" is not understood | `modules/ask.ts:86`, `ai/tasks.ts` |
| 23 | QR-07 | Impossible numbers such as 0000000000 are accepted | `validate.ts:3` |
| 24 | QR-09, §14 | The first menu load is 226 KB and takes 4.2 s on regular 3G (750 kbps), 6.8 s on slow 3G | Guest page `app/t/[token]` |
| 25 | BILL-03, §7.1 | A guest who gives a number sees "We will send your bill to …", but the bill is never sent. Only the feedback link is. They must ask for the bill again on another form | `modules/billing.ts:236` |

**Small things:** the guest count on the dashboard is always 2 per QR table, because nobody is asked; camera checkboxes are only 20 px; one Insights colour has low contrast; the web container runs as root; `apps/web/.eslintcache` should not be in Git.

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
| The web Docker image on its real Debian base | Debian's package server is blocked in this test environment, so an Ubuntu base was used in its place |
| Postgres, the PC installer as a service, a real printer, iPhone Safari | Not available, or not run this time |
| Hindi and Telugu quality, GST and payroll rules, food-safety intervals | These need a native reader, a CA and a food-safety consultant |

## All 87 cases

"Fix" numbers refer to the tables above. Fix 24 was measured in a browser, so it is not in this list.

| Requirement | Case | Result |
|---|---|---|
| PLT-01 | No route with an ID lets one restaurant read or change another (every route × every record) | Pass |
| PLT-01 | An organisation can add a second outlet | **Fail**, fix 14 |
| PLT-02 | Floor and kitchen staff cannot open payroll, settings, audit, marketing or exports | Pass |
| PLT-02 | The sign-in limit cannot be avoided by changing a header | **Fail**, fix 9 |
| PLT-03 | Every staff route refuses roles that are not on its list | Pass |
| PLT-07 | A discount given through a coupon is in the audit log like any other discount | **Fail**, fix 20 |
| PLT-08 | Switching a module off blocks it on the server | Pass |
| MENU-01 | Every listed field survives a save and reaches the guest menu | Pass |
| MENU-02 | A dish with sizes cannot be ordered without choosing one, and add-ons are priced in | Pass |
| MENU-03 | A breakfast-only dish cannot be ordered at dinner | **Fail**, fix 21 |
| MENU-07 | Editing a price from the menu screen keeps the half-plate recipe size | **Fail**, fix 6 |
| QR-03 | One dish selling out does not stop the guest ordering the rest of the cart | **Fail**, fix 3 |
| QR-04 | The guest sees Placed, Waiter confirming, Preparing, Ready, Served in that order | Pass |
| QR-05 | Items added after the bill was made land on one new bill | Pass |
| QR-07 | The phone is optional and a bad number is refused | **Fail**, fix 23 |
| QR-08 | A guest who scans the next day does not get the last guest’s cart or phone number | **Fail**, fix 4 |
| QR-08 | A token signed for one table does not open another | Pass |
| ORD-01 | Equal waiters take turns | Pass |
| ORD-01 | A waiter on the evening shift still gets orders after midnight | **Fail**, fix 5 |
| ORD-01 + STF-03 | A waiter the manager marked present gets orders | **Fail**, fix 8 |
| ORD-04 | With one waiter on shift, an unanswered alert goes straight to the manager after one timeout | Pass |
| ORD-05 | The waiter can change the order at the table and the change is on record | Pass |
| ORD-08 | "ready" reaches someone on shift when the table’s waiter has gone home | **Fail**, fix 8 |
| ORD-10 | The table map follows the order and the bill | Pass |
| ORD-11 | After every item is cancelled the table can be freed | **Fail**, fix 2 |
| ORD-11 | A fully cancelled order is not shown as still being cooked | **Fail**, fix 2 |
| ORD-11 | Cancelling needs a reason | Pass |
| BILL-01 | Removing the service charge keeps the discount already given | **Fail**, fix 13 |
| BILL-02 | A printed bill carries every GST field | Pass |
| BILL-02 | Numbering restarts on 1 April | Pass |
| BILL-03 | A guest who gave a number gets the bill on WhatsApp, as the page promises (journey 7.1) | **Fail**, fix 25 |
| BILL-04 | Amounts are decided on the server whatever the browser sends | Pass |
| BILL-05 | A share and a full payment together never take more than the bill | **Fail**, fix 10 |
| BILL-06 | A rejected order cannot be used to get a big discount past the manager | **Fail**, fix 1 |
| BILL-06 | Exactly 10% needs no PIN, a little more does | Pass |
| BILL-07 | Paying closes the session, marks the table for cleaning and asks for feedback | Pass |
| BILL-08 | A day that has not happened cannot be closed | **Fail**, fix 11 |
| BILL-08 | Cash taken after the day was closed is not lost from the cash record | **Fail**, fix 11 |
| BILL-08 | The GST summary dates a sale by its invoice, not by when it was paid | **Fail**, fix 12 |
| BILL-10 | A refund is reversed in the GST summary, audited, and cannot be repeated | Pass |
| FB-01 | Refuses ratings outside 1 to 5 | Pass |
| FB-02 | Tags Hindi and Telugu hygiene complaints | Pass |
| FB-04 | The review link is the same for 1 star and 5 stars | Pass |
| FB-05 | One low dish rating is enough to alert the manager | Pass |
| MSG-03 | People get messages in the language they chose | **Fail**, fix 15 |
| MSG-04 | The usual ways of saying stop all work | **Fail**, fix 16 |
| MSG-05 | A WhatsApp failure is retried later and then marked sent | Pass |
| INV-02 | Stock that is already expired is refused at the door | Pass |
| INV-03 | Cancelling two dishes never puts back more stock than was taken | **Fail**, fix 18 |
| INV-03 | Changing the menu does not change what an order already on the table uses | **Fail**, fix 6 |
| INV-04 | The alert window follows the restaurant’s setting | Pass |
| INV-05 | Low stock is on the purchase list even with no sales history | Pass |
| INV-06 | Waste needs one of the listed reasons | Pass |
| STF-02 | A night shift can run past midnight | Pass |
| STF-03 | Someone who finishes after midnight can check out, and the hours count | **Fail**, fix 5 |
| STF-03 | Wi-Fi-only check-in cannot be passed from outside with a forged header | **Fail**, fix 9 |
| STF-04 | Leave beyond the balance is refused and a rejected request leaves the balance alone | Pass |
| STF-05 | One day of unpaid leave that is also marked absent is deducted once | **Fail**, fix 7 |
| STF-05 | A day of approved paid leave that is also marked absent is still paid | **Fail**, fix 7 |
| STF-05 | Someone who left during the month is paid for the days they worked | **Fail**, fix 7 |
| STF-05 | Hourly staff the manager marked present are paid | **Fail**, fix 7 |
| STF-05 | Payroll cannot be made final before the month is over | **Fail**, fix 7 |
| STF-05 | A half day costs half a day, and overtime is paid by the hour | Pass |
| STF-05 | PF, ESI and PT stay off until switched on, then show on the slip as placeholders | Pass |
| STF-08, STF-09 | Certificate gaps show, and staff figures are orders served and time to accept | Pass |
| CMP-01 | One reminder at each of 60, 30, 15, 7 and 1 days, then one when it expires | Pass |
| CMP-02 | The calendar comes from a versioned template and follows the frequency the restaurant sets | Pass |
| CMP-03 | A checklist on time is not late, and a fridge at 9 °C opens a task | Pass |
| CMP-03 | Closing checks cannot be ticked off in the morning | **Fail**, fix 17 |
| CMP-03 | Closing checks done just after midnight count for the night before, as late | **Fail**, fix 5 |
| CMP-03 (v1.0 FR-143) | A missed checklist sends a nudge | **Fail**, fix 17 |
| CMP-04 | A task cannot be closed without saying what was done | Pass |
| CMP-06 | The score adds up and every lost point has a reason | Pass |
| CMP-07 | The inspection report is a PDF made well inside 30 seconds | Pass |
| CAM-08 | Table times: 45 minutes of dining and 10 minutes until clean | Pass |
| CAM-14 | No cleaning seen after closing raises an event for review | Pass |
| AI-01 | A new restaurant with no history gets an empty forecast, not an error | Pass |
| AI-05 | Ordinary questions with words like "drop" are answered, not refused as attacks | **Fail**, fix 22 |
| AI-05 | Attacks and other restaurants’ data are refused | Pass |
| AI-05 | Picks the right report for everyday wording | **Fail**, fix 22 |
| MKT-01 | Captions come in English, Hindi and Telugu with the exact coupon code | Pass |
| MKT-04 | A birthday offer goes only to opted-in guests whose birthday is today | Pass |
| MKT-05 | A coupon limited to one use is used once, even with two bills open | **Fail**, fix 19 |
| MKT-05 | Coupon results count only the coupon’s discount, not a manager’s discount on the same bill | **Fail**, fix 19 |
| PORT-01 + PLT-02 | A new owner can sign up but still needs the code | Pass |
| DASH-01 | Today’s numbers match the bills | Pass |
| DASH-02, DASH-03, FB-03 | Ratings, complaints, stock, readiness and staff on shift reach the dashboard and menu report | Pass |
