import { beforeAll, describe, expect, it } from 'vitest';
import { settlePayment } from '@/server/modules/billing';
import { runReminders } from '@/server/modules/compliance';
import { addItem, addDaysISO, dine, dineAndPay, order, prisma, scan, setClock, tenant, type Tenant, stillOpen } from './prd-helpers';

type S = Awaited<ReturnType<Tenant['staff']>>;

describe('BILL billing, GST, payments', () => {
  let t: Tenant, w: S, thali: string;
  beforeAll(async () => {
    t = await tenant('Bill House', 20); await setClock(t.outletId, '2026-12-10T13:00:00+05:30');
    w = await t.staff('waiter', 'Wasim'); await w.client.post('/attendance/check-in'); await t.staff('manager', 'Meena', { pin: '4321' });
    thali = (await addItem(t, 'Thali', 1000)).id;
  });
  it('BILL-02 a printed bill carries every GST field', async () => {
    const { bill } = await dineAndPay(t, w.client, 1, [{ menuItemId: thali, qty: 1 }]);
    const v = (await w.client.get(`/bills/${bill.id}`)).body;
    expect(v.outlet).toMatchObject({ name: 'Bill House', gstin: '36ABCDE1234F1Z5' }); expect(v.outlet.address).toContain('12 MG Road');
    expect(v.bill.invoiceNo).toMatch(/^2026-27\/\d{5}$/); expect(v.bill.invoiceNo.length).toBeLessThanOrEqual(16); expect(v.bill.lines[0].hsn).toBeTruthy();
    expect(v.bill.taxBreakup).toEqual([{ gstBp: 500, taxablePaise: 100_000, cgstPaise: 2_500, sgstPaise: 2_500 }]);
  });
  it('BILL-02 numbering restarts on 1 April', async () => {
    const x = await tenant('Year House', 2), c = await x.staff('waiter', 'Wali'), i = (await addItem(x, 'Tea', 20)).id;
    await setClock(x.outletId, '2027-03-31T22:00:00+05:30'); const a = await dineAndPay(x, c.client, 1, [{ menuItemId: i, qty: 1 }]);
    await setClock(x.outletId, '2027-04-01T09:00:00+05:30'); const b = await dineAndPay(x, c.client, 2, [{ menuItemId: i, qty: 1 }]);
    expect([a.bill.invoiceNo, b.bill.invoiceNo]).toEqual(['2026-27/00001', '2027-28/00001']);
  });
  it('BILL-06 a rejected order cannot be used to get a big discount past the manager', async () => {
    const d = await dine(t, w.client, 2, [{ menuItemId: thali, qty: 1 }]);
    const fake = await order(d, [{ menuItemId: thali, qty: 9 }]); await w.client.post(`/orders/${fake}/reject`, { reason: 'mistake' });
    // ₹900 off a ₹1,000 bill is 90%, far over the 10% limit.
    const r = await w.client.post(`/sessions/${d.sessionId}/bill`, { discount: { kind: 'flat', value: 90_000, reason: 'friend' } });
    expect(r.status, `a waiter with no PIN got a bill for ₹${(r.body.totalPaise ?? 0) / 100}`).toBe(403);
  });
  it('BILL-06 exactly 10% needs no PIN, a little more does', async () => {
    const d = await dine(t, w.client, 3, [{ menuItemId: thali, qty: 1 }]), ask = (value: number, pin?: string) => w.client.post(`/sessions/${d.sessionId}/bill`, { discount: { kind: 'percent', value, reason: 'regular' }, pin });
    expect((await ask(1000)).status).toBe(200); expect((await ask(1001)).status).toBe(403); expect((await ask(1001, '0000')).status).toBe(403); expect((await ask(1001, '4321')).status).toBe(200);
  });
  it('BILL-01 removing the service charge keeps the discount already given', async () => {
    await t.owner.patch('/outlet/settings', { settings: { serviceChargeBp: 500 } });
    const d = await dine(t, w.client, 4, [{ menuItemId: thali, qty: 1 }]);
    await w.client.post(`/sessions/${d.sessionId}/bill`, { discount: { kind: 'percent', value: 1000, reason: 'regular' } });
    const b = (await w.client.post(`/sessions/${d.sessionId}/bill`, { serviceCharge: false })).body; // what the "Remove service charge" button sends
    await t.owner.patch('/outlet/settings', { settings: { serviceChargeBp: 0 } });
    expect({ service: b.serviceChargePaise, discount: b.discountPaise }).toEqual({ service: 0, discount: 10_000 });
  });
  it('BILL-05 a share and a full payment together never take more than the bill', async () => {
    const d = await dine(t, w.client, 5, [{ menuItemId: thali, qty: 1 }]), b = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body;
    const { payments } = (await w.client.post(`/bills/${b.id}/split`, { mode: 'equal', ways: 2 })).body;
    const full = await d.post('/c/bill/pay'); expect(full.status, 'the whole bill cannot be paid while shares are being collected').toBe(409);
    for (const p of payments) await d.post(`/public/pay/${p.token}`, { result: 'success' });
    const got = (await prisma.payment.findMany({ where: { billId: b.id, status: 'SUCCESS' } })).reduce((s, p) => s + p.amountPaise, 0);
    expect(got).toBe(b.totalPaise); expect(await prisma.bill.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'PAID' });
  });
  it('BILL-05 if a gateway still delivers an old payment, the manager is told how much to give back', async () => {
    const d = await dine(t, w.client, 10, [{ menuItemId: thali, qty: 1 }]), b = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body, old = (await d.post('/c/bill/pay')).body;
    const { payments } = (await w.client.post(`/bills/${b.id}/split`, { mode: 'equal', ways: 2 })).body; await d.post(`/public/pay/${payments[0].token}`, { result: 'success' });
    await settlePayment(await t.ctx(), old.id, 'upi', 'late-webhook'); // the first link was opened before the split and paid afterwards
    expect((await prisma.alert.findMany({ where: { outletId: t.outletId, kind: 'payment_problem' } })).map((a) => a.title).join()).toContain('₹525');
  });
  it('BILL-07 paying closes the session, marks the table for cleaning and asks for feedback', async () => {
    const d = await dine(t, w.client, 6, [{ menuItemId: thali, qty: 1 }]); await d.post('/c/customer', { phone: '9812300001' });
    const b = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body; await w.client.post(`/bills/${b.id}/pay`, { method: 'card' });
    expect(await prisma.tableSession.findUnique({ where: { id: d.sessionId } })).toMatchObject({ status: 'closed' });
    expect(await prisma.diningTable.findFirst({ where: { outletId: t.outletId, number: 6 } })).toMatchObject({ state: 'vacated_needs_cleaning' });
    expect(await prisma.message.count({ where: { outletId: t.outletId, type: 'feedback_request', recipient: '+919812300001' } })).toBe(1);
  });
  it('BILL-03 a guest who gave a number gets the bill on WhatsApp, as the page promises (journey 7.1)', async () => {
    const d = await dine(t, w.client, 9, [{ menuItemId: thali, qty: 1 }]); await d.post('/c/customer', { phone: '9812300009' }); // page now says "We will send your bill to ••••••0009"
    const b = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body; await w.client.post(`/bills/${b.id}/pay`, { method: 'cash' });
    const got = (await prisma.message.findMany({ where: { outletId: t.outletId, recipient: '+919812300009' } })).map((m) => m.type);
    expect(got, `messages sent: ${got.join(', ')}`).toContain('bill');
  });
  it('BILL-08 a day that has not happened cannot be closed', async () => {
    expect((await t.owner.post('/closing', { day: '2027-06-01', openingCashPaise: 0, countedCashPaise: 0 })).status).toBeGreaterThanOrEqual(400);
  });
  it('BILL-08 cash taken after the day was closed is not lost from the cash record', async () => {
    const x = await tenant('Close House', 3), c = await x.staff('waiter', 'Wali'), mgr = await x.staff('manager', 'Mina'), i = (await addItem(x, 'Thali', 100)).id; await setClock(x.outletId, '2026-12-10T21:00:00+05:30');
    await dineAndPay(x, c.client, 1, [{ menuItemId: i, qty: 1 }]);
    await x.owner.post('/closing', { openingCashPaise: 0, countedCashPaise: 10_500 });
    expect((await x.owner.get('/closing')).body.stale).toBe(false); await dineAndPay(x, c.client, 2, [{ menuItemId: i, qty: 1 }]);
    expect((await x.owner.get('/closing')).body.stale, 'the page says the closed figures no longer match').toBe(true);
    expect((await mgr.client.post('/closing/reopen', { day: '2026-12-10', reason: 'Late table' })).status, 'only the owner').toBe(403);
    expect((await x.owner.post('/closing/reopen', { day: '2026-12-10', reason: 'Late table' })).status).toBe(200);
    expect((await x.owner.post('/closing', { openingCashPaise: 0, countedCashPaise: 21_000 })).body).toMatchObject({ expectedCashPaise: 21_000, differencePaise: 0 });
    expect(await prisma.auditLog.findFirst({ where: { outletId: x.outletId, action: 'closing.reopen' } })).toMatchObject({ before: { countedCashPaise: 10_500 }, after: { reason: 'Late table' } });
  });
  it('BILL-08 a table that pays at half past midnight belongs to the evening before', async () => {
    const x = await tenant('Night Till', 2), c = await x.staff('waiter', 'Wali'), i = (await addItem(x, 'Thali', 100)).id; await setClock(x.outletId, '2026-12-11T00:30:00+05:30'); await dineAndPay(x, c.client, 1, [{ menuItemId: i, qty: 1 }]);
    const v = (await x.owner.get('/closing')).body; expect(v.dayKey).toBe('2026-12-10'); expect(v.summary.byMethod.cash).toBe(10_500);
    expect((await x.owner.get('/reports/sales-by-day?from=2026-12-10&to=2026-12-11')).body.rows.map((r: unknown[]) => [r[0], r[1]])).toEqual([['2026-12-10', 1], ['2026-12-11', 0]]);
  });
  it('BILL-08 the GST summary dates a sale by its invoice, not by when it was paid', async () => {
    const x = await tenant('Month House', 2), c = await x.staff('waiter', 'Wali'), i = (await addItem(x, 'Thali', 100)).id; await setClock(x.outletId, '2026-12-31T23:50:00+05:30');
    const d = await dine(x, c.client, 1, [{ menuItemId: i, qty: 1 }]), b = (await c.client.post(`/sessions/${d.sessionId}/bill`)).body;
    await setClock(x.outletId, '2027-01-01T00:10:00+05:30'); await c.client.post(`/bills/${b.id}/pay`, { method: 'cash' });
    const dec = String((await x.owner.get('/reports/gst.csv?from=2026-12-01&to=2026-12-31')).body);
    expect(dec, 'the December invoice is missing from December’s GST summary').toContain(`${b.invoiceNo},2026-12-31,Sale`);
    expect(String((await x.owner.get('/reports/gst.csv?from=2027-01-01&to=2027-01-31')).body)).not.toContain(b.invoiceNo);
    await x.owner.post(`/bills/${b.id}/refund`, { reason: 'Cold', method: 'cash' }); expect(String((await x.owner.get('/reports/gst.csv?from=2027-01-01&to=2027-01-31')).body), 'a refund is dated by the refund').toContain(`${b.invoiceNo},2027-01-01,Refund`);
  });
  it('BILL-10 a refund is reversed in the GST summary, audited, and cannot be repeated', async () => {
    const { bill } = await dineAndPay(t, w.client, 7, [{ menuItemId: thali, qty: 1 }]);
    expect((await w.client.post(`/bills/${bill.id}/refund`, { reason: 'x', method: 'cash' })).status).toBe(403);
    expect((await t.owner.post(`/bills/${bill.id}/refund`, { reason: 'Cold food', method: 'cash' })).status).toBe(200);
    expect((await t.owner.post(`/bills/${bill.id}/refund`, { reason: 'again', method: 'cash' })).status).toBe(409);
    const csv = String((await t.owner.get('/reports/gst.csv')).body); expect(csv.split('\n').filter((l) => l.startsWith(bill.invoiceNo))).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { outletId: t.outletId, action: 'bill.refund' } })).toBe(1);
  });
  it('BILL-04 amounts are decided on the server whatever the browser sends', async () => {
    const d = await scan(t, 8); await d.post('/c/cart', { menuItemId: thali, qty: 1, unitPricePaise: 1, pricePaise: 1 }); await d.post('/c/orders', { idempotencyKey: 'p' });
    expect((await d.get('/c/state')).body.orders[0].items[0].unitPricePaise).toBe(100_000);
  });
});

describe('FB feedback', () => {
  let t: Tenant, w: S, tea: string;
  beforeAll(async () => { t = await tenant('Feedback House', 6); w = await t.staff('waiter', 'Wasim'); await t.staff('manager', 'Meena'); tea = (await addItem(t, 'Tea', 20)).id; await t.owner.patch('/outlet/settings', { googleReviewUrl: 'https://g.page/r/x/review' }); });
  const rate = async (n: number, b: object) => { const { bill, d } = await dineAndPay(t, w.client, n, [{ menuItemId: tea, qty: 1 }]); const f = await prisma.feedback.findUniqueOrThrow({ where: { billId: bill.id }, include: { ratings: true } }); return d.post(`/public/feedback/${f.token}`, { items: f.ratings.map((r) => ({ id: r.id, rating: 3 })), ...b }); };
  it('FB-01 refuses ratings outside 1 to 5', async () => { expect((await rate(1, { overall: 6 })).status).toBe(400); });
  it('FB-04 the review link is the same for 1 star and 5 stars', async () => { expect((await rate(2, { overall: 1, comment: 'bad' })).body).toEqual((await rate(3, { overall: 5, comment: 'great' })).body); });
  it('FB-05 one low dish rating is enough to alert the manager', async () => {
    const before = await prisma.alert.count({ where: { outletId: t.outletId, kind: 'low_rating' } });
    const { bill, d } = await dineAndPay(t, w.client, 4, [{ menuItemId: tea, qty: 1 }]); const f = await prisma.feedback.findUniqueOrThrow({ where: { billId: bill.id }, include: { ratings: true } });
    await d.post(`/public/feedback/${f.token}`, { overall: 4, items: [{ id: f.ratings[0].id, rating: 1 }] });
    expect(await prisma.alert.count({ where: { outletId: t.outletId, kind: 'low_rating' } })).toBe(before + 1);
  });
  it('FB-02 tags Hindi and Telugu hygiene complaints', async () => {
    await rate(5, { overall: 2, comment: 'टेबल गंदा था' }); await rate(6, { overall: 2, comment: 'టేబుల్ మురికిగా ఉంది' });
    const f = await prisma.feedback.findMany({ where: { outletId: t.outletId, overall: 2 } });
    expect(f.map((x) => (x.topics as string[]).includes('hygiene'))).toEqual([true, true]);
  });
});

describe('MSG messaging hub', () => {
  let t: Tenant;
  beforeAll(async () => { t = await tenant('Message House', 2); await setClock(t.outletId, '2026-12-10T10:00:00+05:30'); });
  stillOpen('MSG-03 people get messages in the language they chose', async () => {
    await t.owner.patch('/me', { locale: 'te' });
    await t.owner.post('/documents', { type: 'pest_control', title: 'Pest', issuedOn: '2026-11-20', expiresOn: addDaysISO('2026-12-10', 7) });
    await runReminders(await t.ctx());
    const m = await prisma.message.findFirstOrThrow({ where: { outletId: t.outletId, type: 'compliance_reminder' } });
    expect(m.lang).toBe('te');
  });
  it('MSG-04 the usual ways of saying stop all work', async () => {
    const said = ['STOP', 'stop.', ' Stop ', 'STOP ALL', 'Stop please', 'Unsubscribe', 'opt out'], missed: string[] = [];
    for (const text of said) {
      await prisma.customer.upsert({ where: { outletId_phone: { outletId: t.outletId, phone: '+919800000001' } }, update: { consentMarketing: true }, create: { outletId: t.outletId, phone: '+919800000001', consentMarketing: true } });
      await t.owner.post('/messages/simulate-inbound', { from: '9800000001', text });
      if ((await prisma.customer.findFirstOrThrow({ where: { outletId: t.outletId, phone: '+919800000001' } })).consentMarketing) missed.push(text);
    }
    expect(missed).toEqual([]);
  });
});
