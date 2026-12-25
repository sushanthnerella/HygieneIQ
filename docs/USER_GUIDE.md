# How to use HygieneIQ

The same guide is inside the app at `/guide`. To change it, edit `apps/web/src/lib/guide.ts` and run `bash scripts/guide.sh`.

## Start here

### Create your restaurant

You can do this alone, in about 5 minutes. You need a phone or computer with internet.

1. Open the HygieneIQ address and press **Add your restaurant**.
2. Fill in the restaurant name, your name, mobile number, email and a password of at least 10 characters.
3. To look around first, tick **Start with sample menu & tables**. You can change or remove the samples later.
4. Press **Create restaurant**.
5. You see a **recovery code**. Write it down or press **Save as a file**. It is the only way back in if you forget your password.
6. Three short steps follow: restaurant details, registrations (GSTIN, FSSAI number and UPI ID), then rooms and tables. Leave anything you do not have yet; you can add it later under **Settings**.

![The Today page with the list of steps left to do](../apps/web/public/guide/checklist.webp)

- The **Today** page then shows what is left to do, with a button for each step. It goes away when you have finished.
- If your business already uses HygieneIQ, do not sign up again. See “Add another restaurant”.

### Add your menu

Guests see changes on their phones straight away.

1. Open **Menu** and press **Add category**. For example: Starters.
2. Press **Add dish**. Enter the name and price, and choose veg, non-veg or egg.
3. Add a photo if you have one. A phone photo is fine; it is made smaller for you.
4. For Half and Full, press **Add a size** and give each its price.
5. Press **Save dish**.

![The menu page with categories and dishes](../apps/web/public/guide/menu.webp)

- When a dish runs out, press **Mark sold out**. Guests can no longer order it.
- New dishes use 5% GST until you change it. Ask your CA for the right rate.

### Print the table QR codes

Each table has its own code, so an order always arrives with the right table number.

1. Open **Tables and QR codes**.
2. Press **Print QR sheet**. Six codes fit on one page.
3. Cut them out and fix one to each table.
4. Scan one with your own phone to check that the menu opens.

![Tables with a print button](../apps/web/public/guide/tables.webp)

- If a code is misused, open the table and press **Replace QR code**. The old print stops working, so print that table again.

### Add your staff

Each person uses their own phone. There is no app to install.

1. Open **Staff** and press **Add staff member**. Enter the name, role, mobile number and pay.
2. Press **Login code** next to their name. A 6-digit code appears. It works for 10 minutes.
3. On their phone, they open the same HygieneIQ address, press **Sign in**, enter their mobile number and then the code.
4. Each day they press **Check in**. Orders go only to waiters who are checked in.

![The staff list with login code buttons](../apps/web/public/guide/staff.webp)

**What each role can do**

| Role | Can do |
| --- | --- |
| Waiter | Take and confirm orders, serve, make bills, take payment |
| Kitchen | See and finish kitchen tickets, stock, checklists |
| Cashier | Bills, payments, daily closing, mark dishes sold out |
| Manager | Everything except what only the owner may do, such as making salaries final |
| Consultant | Food safety pages only |

- Give managers a **Manager PIN**. It is asked for when staff cancel an item or give a large discount.

### Take UPI payments

Guests pay straight into your own bank account. HygieneIQ never holds your money.

1. Open **Settings**, then **Restaurant details**.
2. Enter your **UPI ID for payments**, for example yourname@okhdfcbank, and press **Save**.
3. Pay a small bill yourself, and check that the money reaches your bank.

- After a guest pays, check your bank app or soundbox. Then press **UPI money received**. The app cannot see your bank account.
- Cash and card work without any setup.

## Every day

### From order to paid

Try this once yourself before your first guest does.

![The kitchen screen with new, preparing and ready tickets](../apps/web/public/guide/kitchen.webp)

**The guest**

1. Scans the table code. The menu opens in English, Hindi or Telugu.
2. Adds dishes and presses **Place order**.

**The waiter**

1. The phone rings. Press **Accept, I am going**. If nobody answers in 60 seconds, another waiter is asked, then the manager.
2. At the table, press **Check and confirm**. Change or add dishes, then press **Confirm and send to kitchen**.
3. When the food is ready, take it to the table and press **Mark served**.

**The kitchen**

1. Open HygieneIQ on a tablet or screen and sign in as kitchen staff.
2. Press **Start preparing**, then **Mark ready**.

**The bill**

1. Open the table and press **Make the bill**. Add a discount or split it if needed.
2. Choose **Cash**, **Card** or **UPI money received**. The table closes, and the guest can rate the meal.

- Each morning, the waiter presses **Turn on sound for alerts** and keeps the page open. A locked phone may not ring.

### Close the day

Do this every night, so that missing cash is noticed the same day.

1. Open **Daily closing**.
2. Enter the cash you started with and the cash in the drawer now.
3. Look at the difference, then press **Close the day**.

![The daily closing page](../apps/web/public/guide/closing.webp)

- For your accountant, choose the dates under **GST summary for your accountant** and press **Download CSV**. HygieneIQ does not file GST returns.
- A working day ends at 4 AM, so late-night bills count for the evening before. You can change this in **Settings**.

## CCTV

### Connect your CCTV cameras

Use up to 3 of the cameras you already have. HygieneIQ then shows which tables are free, busy or need cleaning. It does not recognise faces.

![The Cameras page with the camera link](../apps/web/public/guide/cctv.webp)

**What you need**

1. A PC in the restaurant that stays on during opening hours, on the same router as the cameras. Your billing PC is fine.
2. The user name and password of your CCTV recorder. Your CCTV installer has them if you do not.

**Step 1: start the camera link**

1. On that PC, sign in to HygieneIQ and open **Cameras**.
2. Press **Download the camera link**.
3. Open Downloads, right-click the zip file and choose **Extract All**. Put the folder in Documents.
4. Open the folder and double-click **START-WINDOWS.bat**. If Windows shows a blue warning, press **More info**, then **Run anyway**.
5. Wait about 5 minutes the first time. The Cameras page then shows **Camera link: working**.
6. Leave the black window open. It starts by itself the next time you sign in to Windows.

**Step 2: add a camera**

1. Press **Add camera**. Give it a name and choose what it sees.
2. Choose the make of your camera or recorder.
3. Press **Find cameras on my network** and choose the address you see. If nothing is found, read the address on the recorder: Menu, then Network. It looks like 192.168.1.20.
4. Enter the recorder’s user name and password.
5. Enter the camera number shown on the recorder’s screen, and press **Connect and check**.

**Step 3: mark the tables**

1. Wait until the tables are clean and empty. Press **Take new reference picture**.
2. Press **Mark tables**. Choose a table, tap the corners around it and its chairs, and press **Use this shape**.
3. Do the same for each table the camera sees, then press **Save areas**.

**Which password?**

| Make | What to enter |
| --- | --- |
| CP Plus, Dahua, Hikvision, Prama, Uniview | The recorder’s user name and password |
| Imou | User name admin. The password is the safety code on the camera’s sticker |
| TP-Link Tapo | In the Tapo app: camera, Settings, Advanced settings, Camera account. Make one there |
| EZVIZ | User name admin. The password is the verification code on the camera’s sticker |
| Another make | Ask your installer for the RTSP substream link, and choose “Another make” |

**If it does not connect**

| You see | Do this |
| --- | --- |
| The camera link is not running | Open START-WINDOWS.bat on the PC again, and check its internet |
| No picture from this camera | Check the password and the camera number. Check that the recorder allows RTSP: Menu, Network, RTSP, port 554 |
| None found | The PC must use the same router as the recorder. Guest Wi-Fi will not work |
| This copy was replaced | Someone downloaded the link again. Download it on this PC too |
| The camera is too dark or blurred | Clean the lens, or switch on a light near it |

- Your video stays in the restaurant. HygieneIQ receives table states, blurred pictures of events, and a blurred live picture only while someone has the Cameras page open.
- Put up a sign saying that CCTV is in use. Press **CCTV notice (PDF)** to print one.
- Cameras make mistakes. Staff can correct a table with one tap, and **How often staff correct the camera** shows how well it does.
- Do not open ports on your router for this. It is not needed, and it is not safe.

## Back of house

### Track stock and expiry

Start with the five ingredients that cost you most, not with everything.

1. Open **Stock**, then **Ingredients**, and press **Add ingredient**.
2. When goods arrive, press **Receive stock**. Take a photo of the label or type the batch and expiry date.
3. In **Menu**, edit a dish and fill in **Recipe for one portion**. Stock then goes down with each order.
4. Each morning, look at **Use first**.
5. Before you buy, look at **What to buy**.

![The list of ingredients to use first](../apps/web/public/guide/stock.webp)

- If something is thrown away, press **Record waste**. After a month you will see what waste costs you.

### Be ready for a food inspection

Keep your papers and daily checks in one place.

1. Open **Food safety**, then **Documents**, and press **Add document**. Take a photo of your FSSAI licence. Check the number and date before you save.
2. Add water test, pest control, and each cook’s medical and FoSTaC certificates.
3. Staff fill in the daily **Checklists** on their phones.
4. When an inspector comes, press **Inspection report (PDF)**.

![The food safety score and what to fix](../apps/web/public/guide/food-safety.webp)

- You are reminded 60, 30, 15, 7 and 1 days before a paper expires.
- The score is your own check. It is not an official FSSAI rating.

### Attendance and salaries

Attendance comes from the daily check-in, so there is no register to copy.

1. Open **Staff**, then **Attendance**, to see or correct a day.
2. Staff ask for leave on their phones. Approve it under **Leave**.
3. At the end of the month open **Payroll**, choose the month and press **Work out salaries**.
4. Check the amounts. The owner then presses **Make final and send payslips**.

- A day with no record counts as paid. The page tells you how many there are.
- PF, ESI and professional tax are off until you turn them on. Ask your CA first.

## Your account

### I cannot sign in

**Owner: forgot the password**

1. On the sign-in page press **Use email and password**, then **Forgot your password?**
2. Enter your email, your recovery code and a new password.
3. Save the new recovery code. The old one no longer works.

**Staff: need a code**

1. Ask your manager to open **Staff** and press **Login code** next to your name.

**Lost the recovery code as well**

If you are still signed in somewhere, open **Settings**, then **Your login**, and press **Make a new recovery code**. If not, contact the people who run your HygieneIQ server.

### Add another restaurant

One login can hold all your restaurants. Their menus, staff and money stay separate.

1. Press **Add another restaurant** at the bottom of the menu on the left.
2. Enter its name and complete the three setup steps.
3. Use the list at the bottom of the menu to switch between restaurants.

### What needs an outside account

The rest of the app works without these. The people who run your HygieneIQ server connect them.

| Service | Until it is connected |
| --- | --- |
| WhatsApp | Bills and offers are not sent. Guests see the bill on their phone |
| Razorpay | Staff confirm each UPI payment by hand |
| Instagram | You can write posts, but not publish them |
| SMS | Staff sign in with a code from their manager |
