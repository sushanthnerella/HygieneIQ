/** The user guide. Shown at /guide and written to docs/USER_GUIDE.md by scripts/guide.sh. **Bold** marks the words on a button, tab or field. */
export interface Topic { id: string; title: string; intro: string; picture?: { file: string; alt: string }; steps?: string[]; parts?: { title: string; steps?: string[]; text?: string; table?: { head: string[]; rows: string[][] } }[]; notes?: string[] }
export const GUIDE: { group: string; topics: Topic[] }[] = [
  { group: 'Start here', topics: [
    { id: 'start', title: 'Create your restaurant', intro: 'You can do this alone, in about 5 minutes. You need a phone or computer with internet.', picture: { file: 'checklist', alt: 'The Today page with the list of steps left to do' }, steps: [
      'Open the HygieneIQ address and press **Add your restaurant**.',
      'Fill in the restaurant name, your name, mobile number, email and a password of at least 10 characters.',
      'To look around first, tick **Start with sample menu & tables**. You can change or remove the samples later.',
      'Press **Create restaurant**.',
      'You see a **recovery code**. Write it down or press **Save as a file**. It is the only way back in if you forget your password.',
      'Three short steps follow: restaurant details, registrations (GSTIN, FSSAI number and UPI ID), then rooms and tables. Leave anything you do not have yet; you can add it later under **Settings**.',
    ], notes: ['The **Today** page then shows what is left to do, with a button for each step. It goes away when you have finished.', 'If your business already uses HygieneIQ, do not sign up again. See “Add another restaurant”.'] },
    { id: 'menu', title: 'Add your menu', intro: 'Guests see changes on their phones straight away.', picture: { file: 'menu', alt: 'The menu page with categories and dishes' }, steps: [
      'Open **Menu** and press **Add category**. For example: Starters.',
      'Press **Add dish**. Enter the name and price, and choose veg, non-veg or egg.',
      'Add a photo if you have one. A phone photo is fine; it is made smaller for you.',
      'For Half and Full, press **Add a size** and give each its price.',
      'Press **Save dish**.',
    ], notes: ['When a dish runs out, press **Mark sold out**. Guests can no longer order it.', 'New dishes use 5% GST until you change it. Ask your CA for the right rate.'] },
    { id: 'tables', title: 'Print the table QR codes', intro: 'Each table has its own code, so an order always arrives with the right table number.', picture: { file: 'tables', alt: 'Tables with a print button' }, steps: [
      'Open **Tables and QR codes**.', 'Press **Print QR sheet**. Six codes fit on one page.', 'Cut them out and fix one to each table.', 'Scan one with your own phone to check that the menu opens.',
    ], notes: ['If a code is misused, open the table and press **Replace QR code**. The old print stops working, so print that table again.'] },
    { id: 'staff', title: 'Add your staff', intro: 'Each person uses their own phone. There is no app to install.', picture: { file: 'staff', alt: 'The staff list with login code buttons' }, steps: [
      'Open **Staff** and press **Add staff member**. Enter the name, role, mobile number and pay.',
      'Press **Login code** next to their name. A 6-digit code appears. It works for 10 minutes.',
      'On their phone, they open the same HygieneIQ address, press **Sign in**, enter their mobile number and then the code.',
      'Each day they press **Check in**. Orders go only to waiters who are checked in.',
    ], parts: [{ title: 'What each role can do', table: { head: ['Role', 'Can do'], rows: [['Waiter', 'Take and confirm orders, serve, make bills, take payment'], ['Kitchen', 'See and finish kitchen tickets, stock, checklists'], ['Cashier', 'Bills, payments, daily closing, mark dishes sold out'], ['Manager', 'Everything except what only the owner may do, such as making salaries final'], ['Consultant', 'Food safety pages only']] } }], notes: ['Give managers a **Manager PIN**. It is asked for when staff cancel an item or give a large discount.'] },
    { id: 'payments', title: 'Take UPI payments', intro: 'Guests pay straight into your own bank account. HygieneIQ never holds your money.', steps: [
      'Open **Settings**, then **Restaurant details**.', 'Enter your **UPI ID for payments**, for example yourname@okhdfcbank, and press **Save**.', 'Pay a small bill yourself, and check that the money reaches your bank.',
    ], notes: ['After a guest pays, check your bank app or soundbox. Then press **UPI money received**. The app cannot see your bank account.', 'Cash and card work without any setup.'] },
  ] },
  { group: 'Every day', topics: [
    { id: 'service', title: 'From order to paid', intro: 'Try this once yourself before your first guest does.', picture: { file: 'kitchen', alt: 'The kitchen screen with new, preparing and ready tickets' }, parts: [
      { title: 'The guest', steps: ['Scans the table code. The menu opens in English, Hindi or Telugu.', 'Adds dishes and presses **Place order**.'] },
      { title: 'The waiter', steps: ['The phone rings. Press **Accept, I am going**. If nobody answers in 60 seconds, another waiter is asked, then the manager.', 'At the table, press **Check and confirm**. Change or add dishes, then press **Confirm and send to kitchen**.', 'When the food is ready, take it to the table and press **Mark served**.'] },
      { title: 'The kitchen', steps: ['Open HygieneIQ on a tablet or screen and sign in as kitchen staff.', 'Press **Start preparing**, then **Mark ready**.'] },
      { title: 'The bill', steps: ['Open the table and press **Make the bill**. Add a discount or split it if needed.', 'Choose **Cash**, **Card** or **UPI money received**. The table closes, and the guest can rate the meal.'] },
    ], notes: ['Each morning, the waiter presses **Turn on sound for alerts** and keeps the page open. A locked phone may not ring.'] },
    { id: 'closing', title: 'Close the day', intro: 'Do this every night, so that missing cash is noticed the same day.', picture: { file: 'closing', alt: 'The daily closing page' }, steps: [
      'Open **Daily closing**.', 'Enter the cash you started with and the cash in the drawer now.', 'Look at the difference, then press **Close the day**.',
    ], notes: ['For your accountant, choose the dates under **GST summary for your accountant** and press **Download CSV**. HygieneIQ does not file GST returns.', 'A working day ends at 4 AM, so late-night bills count for the evening before. You can change this in **Settings**.'] },
  ] },
  { group: 'CCTV', topics: [
    { id: 'cctv', title: 'Connect your CCTV cameras', intro: 'Use up to 3 of the cameras you already have. HygieneIQ then shows which tables are free, busy or need cleaning. It does not recognise faces.', picture: { file: 'cctv', alt: 'The Cameras page with the camera link' }, parts: [
      { title: 'What you need', steps: ['A PC in the restaurant that stays on during opening hours, on the same router as the cameras. Your billing PC is fine.', 'The user name and password of your CCTV recorder. Your CCTV installer has them if you do not.'] },
      { title: 'Step 1: start the camera link', steps: [
        'On that PC, sign in to HygieneIQ and open **Cameras**.', 'Press **Download the camera link**.', 'Open Downloads, right-click the zip file and choose **Extract All**. Put the folder in Documents.',
        'Open the folder and double-click **START-WINDOWS.bat**. If Windows shows a blue warning, press **More info**, then **Run anyway**.', 'Wait about 5 minutes the first time. The Cameras page then shows **Camera link: working**.', 'Leave the black window open. It starts by itself the next time you sign in to Windows.'] },
      { title: 'Step 2: add a camera', steps: [
        'Press **Add camera**. Give it a name and choose what it sees.', 'Choose the make of your camera or recorder.', 'Press **Find cameras on my network** and choose the address you see. If nothing is found, read the address on the recorder: Menu, then Network. It looks like 192.168.1.20.',
        'Enter the recorder’s user name and password.', 'Enter the camera number shown on the recorder’s screen, and press **Connect and check**.'] },
      { title: 'Step 3: mark the tables', steps: [
        'Wait until the tables are clean and empty. Press **Take new reference picture**.', 'Press **Mark tables**. Choose a table, tap the corners around it and its chairs, and press **Use this shape**.', 'Do the same for each table the camera sees, then press **Save areas**.'] },
      { title: 'Which password?', table: { head: ['Make', 'What to enter'], rows: [['CP Plus, Dahua, Hikvision, Prama, Uniview', 'The recorder’s user name and password'], ['Imou', 'User name admin. The password is the safety code on the camera’s sticker'], ['TP-Link Tapo', 'In the Tapo app: camera, Settings, Advanced settings, Camera account. Make one there'], ['EZVIZ', 'User name admin. The password is the verification code on the camera’s sticker'], ['Another make', 'Ask your installer for the RTSP substream link, and choose “Another make”']] } },
      { title: 'If it does not connect', table: { head: ['You see', 'Do this'], rows: [['The camera link is not running', 'Open START-WINDOWS.bat on the PC again, and check its internet'], ['No picture from this camera', 'Check the password and the camera number. Check that the recorder allows RTSP: Menu, Network, RTSP, port 554'], ['None found', 'The PC must use the same router as the recorder. Guest Wi-Fi will not work'], ['This copy was replaced', 'Someone downloaded the link again. Download it on this PC too'], ['The camera is too dark or blurred', 'Clean the lens, or switch on a light near it']] } },
    ], notes: ['Your video stays in the restaurant. HygieneIQ receives table states, blurred pictures of events, and a blurred live picture only while someone has the Cameras page open.', 'Put up a sign saying that CCTV is in use. Press **CCTV notice (PDF)** to print one.', 'Cameras make mistakes. Staff can correct a table with one tap, and **How often staff correct the camera** shows how well it does.', 'Do not open ports on your router for this. It is not needed, and it is not safe.'] },
  ] },
  { group: 'Back of house', topics: [
    { id: 'stock', title: 'Track stock and expiry', intro: 'Start with the five ingredients that cost you most, not with everything.', picture: { file: 'stock', alt: 'The list of ingredients to use first' }, steps: [
      'Open **Stock**, then **Ingredients**, and press **Add ingredient**.', 'When goods arrive, press **Receive stock**. Take a photo of the label or type the batch and expiry date.', 'In **Menu**, edit a dish and fill in **Recipe for one portion**. Stock then goes down with each order.', 'Each morning, look at **Use first**.', 'Before you buy, look at **What to buy**.',
    ], notes: ['If something is thrown away, press **Record waste**. After a month you will see what waste costs you.'] },
    { id: 'food-safety', title: 'Be ready for a food inspection', intro: 'Keep your papers and daily checks in one place.', picture: { file: 'food-safety', alt: 'The food safety score and what to fix' }, steps: [
      'Open **Food safety**, then **Documents**, and press **Add document**. Take a photo of your FSSAI licence. Check the number and date before you save.', 'Add water test, pest control, and each cook’s medical and FoSTaC certificates.', 'Staff fill in the daily **Checklists** on their phones.', 'When an inspector comes, press **Inspection report (PDF)**.',
    ], notes: ['You are reminded 60, 30, 15, 7 and 1 days before a paper expires.', 'The score is your own check. It is not an official FSSAI rating.'] },
    { id: 'salaries', title: 'Attendance and salaries', intro: 'Attendance comes from the daily check-in, so there is no register to copy.', steps: [
      'Open **Staff**, then **Attendance**, to see or correct a day.', 'Staff ask for leave on their phones. Approve it under **Leave**.', 'At the end of the month open **Payroll**, choose the month and press **Work out salaries**.', 'Check the amounts. The owner then presses **Make final and send payslips**.',
    ], notes: ['A day with no record counts as paid. The page tells you how many there are.', 'PF, ESI and professional tax are off until you turn them on. Ask your CA first.'] },
  ] },
  { group: 'Your account', topics: [
    { id: 'password', title: 'I cannot sign in', intro: '', parts: [
      { title: 'Owner: forgot the password', steps: ['On the sign-in page press **Use email and password**, then **Forgot your password?**', 'Enter your email, your recovery code and a new password.', 'Save the new recovery code. The old one no longer works.'] },
      { title: 'Staff: need a code', steps: ['Ask your manager to open **Staff** and press **Login code** next to your name.'] },
      { title: 'Lost the recovery code as well', text: 'If you are still signed in somewhere, open **Settings**, then **Your login**, and press **Make a new recovery code**. If not, contact the people who run your HygieneIQ server.' },
    ] },
    { id: 'second', title: 'Add another restaurant', intro: 'One login can hold all your restaurants. Their menus, staff and money stay separate.', steps: [
      'Press **Add another restaurant** at the bottom of the menu on the left.', 'Enter its name and complete the three setup steps.', 'Use the list at the bottom of the menu to switch between restaurants.',
    ] },
    { id: 'whatsapp', title: 'What needs an outside account', intro: 'The rest of the app works without these. The people who run your HygieneIQ server connect them.', parts: [{ title: '', table: { head: ['Service', 'Until it is connected'], rows: [['WhatsApp', 'Bills and offers are not sent. Guests see the bill on their phone'], ['Razorpay', 'Staff confirm each UPI payment by hand'], ['Instagram', 'You can write posts, but not publish them'], ['SMS', 'Staff sign in with a code from their manager']] } }] },
  ] },
];
