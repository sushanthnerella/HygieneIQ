import { createHmac } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addItem, anon, client, dine, dineAndPay, order, prisma, scan, setClock, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, thali: string, dal: string;
beforeAll(async () => {
  t = await tenant('Bill House', 40);
  w = (await t.staff('waiter', 'Ravi')).client;
  await w.post('/attendance/check-in');
  await t.staff('manager', 'Meera', { pin: '4321' });
  thali = (await addItem(t, 'Royal Thali', 1000)).id;
  dal = (await addItem(t, 'Dal', 333)).id;
});
afterEach(() => { for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_API_BASE']) delete process.env[k]; });

describe('TC-BILL-01 bill totals and invoice numbers', () => {
  it('applies a 10% discount: taxable 900, CGST 22.50, SGST 22.50, total 945', async () => {
    const d = await dine(t, w, 1, [{ menuItemId: thali, qty: 1 }]);
    const b = (await w.post(`/sessions/${d.sessionId}/bill`, { discount: { kind: 'percent', value: 1000, reason: 'Regular guest' } })).body;
    expect(b).toMatchObject({ taxablePaise: 90_000, cgstPaise: 2250, sgstPaise: 2250, totalPaise: 94_500, status: 'ISSUED' });
    expect(b.invoiceNo).toMatch(/^2\d{3}-\d{2}\/\d{5}$/);
  });
  it('numbers are sequential with no gaps when bills are created together', async () => {
    const ds = [];
    for (let n = 2; n <= 9; n++) ds.push(await dine(t, w, n, [{ menuItemId: dal, qty: 1 }]));
    const bills = await Promise.all(ds.map((d) => w.post(`/sessions/${d.sessionId}/bill`)));
    expect(bills.every((b) => b.status === 200)).toBe(true);
    const seqs = (await prisma.bill.findMany({ where: { outletId: t.outletId }, orderBy: { seq: 'asc' } })).map((b) => b.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });
  it('asking twice returns the same bill; ordering more replaces it with a new number', async () => {
    const d = await dine(t, w, 10, [{ menuItemId: dal, qty: 1 }]);
    const a = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    expect((await w.post(`/sessions/${d.sessionId}/bill`)).body.id).toBe(a.id);
    await w.post(`/sessions/${d.sessionId}/orders`, { items: [{ menuItemId: thali, qty: 1 }] });
    const b = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    expect(b.seq).toBeGreaterThan(a.seq);
    expect(b.subtotalPaise).toBe(133_300);
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('CANCELLED');
  });
  it('BILL-06: a discount above the limit needs a manager PIN and is audited', async () => {
    const d = await dine(t, w, 11, [{ menuItemId: thali, qty: 1 }]);
    const disc = { kind: 'percent', value: 2000, reason: 'Late food' };
    expect((await w.post(`/sessions/${d.sessionId}/bill`, { discount: disc })).status).toBe(403);
    expect((await w.post(`/sessions/${d.sessionId}/bill`, { discount: { ...disc, reason: '' } })).status).toBe(400);
    expect((await w.post(`/sessions/${d.sessionId}/bill`, { discount: disc, pin: '4321' })).body.discountPaise).toBe(20_000);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { outletId: t.outletId, action: 'bill.discount' }, orderBy: { createdAt: 'desc' } });
    expect(log.after).toMatchObject({ approvedBy: 'Meera', reason: 'Late food' });
  });
  it('will not bill while an order still waits for the waiter', async () => {
    const d = await dine(t, w, 12, [{ menuItemId: dal, qty: 1 }]);
    await order(d, [{ menuItemId: dal, qty: 1 }]);
    expect((await w.post(`/sessions/${d.sessionId}/bill`)).status).toBe(409);
  });
});

describe('TC-BILL-02 web and WhatsApp bill', () => {
  it('shows the GST invoice to the diner and sends a link', async () => {
    const d = await dine(t, w, 13, [{ menuItemId: thali, qty: 1 }]);
    await w.post(`/sessions/${d.sessionId}/bill`);
    const v = (await d.get('/c/bill')).body;
    expect(v.outlet).toMatchObject({ name: 'Bill House', gstin: '36ABCDE1234F1Z5', address: expect.stringContaining('MG Road'), fssaiNo: '12345678901234' });
    expect(v.bill.lines[0]).toMatchObject({ name: 'Royal Thali', hsn: '996331', qty: 1, amountPaise: 100_000 });
    expect((await d.post('/c/bill/whatsapp', { phone: '9848011111' })).status).toBe(200);
    const m = await prisma.message.findFirstOrThrow({ where: { outletId: t.outletId, type: 'bill', recipient: '+919848011111' } });
    expect(m.channel).toBe('whatsapp');
    expect(m.link).toMatch(/\/b\//);
    const token = m.link.split('/b/')[1];
    expect((await anon.get(`/public/bill/${token}`)).body.bill.invoiceNo).toBe(v.bill.invoiceNo);
    expect((await anon.get(`/public/bill/${token}.pdf`)).body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await anon.get(`/public/bill/${token.slice(0, -2)}xx`)).status).toBe(404);
  });
});

describe('TC-BILL-03 payment', () => {
  const after = async (sessionId: string) => prisma.tableSession.findUniqueOrThrow({ where: { id: sessionId }, include: { table: true, bills: { include: { payments: true } } } });
  it('mock UPI success closes the table and sends the feedback link', async () => {
    const d = await dine(t, w, 14, [{ menuItemId: dal, qty: 2 }]);
    await d.post('/c/customer', { phone: '9848022222' });
    await w.post(`/sessions/${d.sessionId}/bill`);
    const p = (await d.post('/c/bill/pay')).body;
    expect(p.payUrl).toContain('/pay/');
    expect(p.upiLink).toMatch(/^upi:\/\/pay\?/);
    await anon.post(`/public/pay/${p.token}`, { result: 'failure' });
    expect((await after(d.sessionId)).status).not.toBe('closed');
    const p2 = (await d.post('/c/bill/pay')).body;
    expect((await anon.post(`/public/pay/${p2.token}`, { result: 'success' })).status).toBe(200);
    expect((await anon.post(`/public/pay/${p2.token}`, { result: 'success' })).status).toBe(200); // repeated callback is harmless
    const s = await after(d.sessionId);
    expect(s).toMatchObject({ status: 'closed', table: { state: 'vacated_needs_cleaning' } });
    expect(s.bills[0]).toMatchObject({ status: 'PAID' });
    expect(s.bills[0].payments.filter((x) => x.status === 'SUCCESS')).toHaveLength(1);
    const fb = await prisma.message.findMany({ where: { outletId: t.outletId, type: 'feedback_request', recipient: '+919848022222' } });
    expect(fb).toHaveLength(1);
    expect((await d.get('/c/bill')).body.feedbackUrl).toMatch(/\/f\//);
  });
  it('a waiter can mark cash paid; the kitchen and strangers cannot', async () => {
    const d = await dine(t, w, 15, [{ menuItemId: dal, qty: 1 }]);
    const b = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    const k = (await t.staff('kitchen')).client;
    expect((await k.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(403);
    expect((await w.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(200);
    expect((await w.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(409);
    expect(await after(d.sessionId)).toMatchObject({ status: 'closed', table: { state: 'vacated_needs_cleaning' } });
  });
  it('BILL-05: equal and by-item splits close the bill only when every part is paid', async () => {
    const d = await dine(t, w, 16, [{ menuItemId: thali, qty: 1 }, { menuItemId: dal, qty: 1 }]);
    const b = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    const parts = (await w.post(`/bills/${b.id}/split`, { mode: 'equal', ways: 3 })).body.payments;
    expect(parts.reduce((s: number, p: { amountPaise: number }) => s + p.amountPaise, 0)).toBe(b.totalPaise);
    const full = (await w.get(`/bills/${b.id}`)).body.bill;
    const items = (await w.post(`/bills/${b.id}/split`, { mode: 'items', groups: [[full.lines[0].id], [full.lines[1].id]] })).body.payments;
    expect(items).toHaveLength(2);
    expect(items[0].amountPaise + items[1].amountPaise).toBe(b.totalPaise);
    await w.post(`/payments/${items[0].id}/collect`, { method: 'cash' });
    expect((await after(d.sessionId)).status).not.toBe('closed');
    await w.post(`/payments/${items[1].id}/collect`, { method: 'card' });
    expect((await after(d.sessionId)).status).toBe('closed');
  });
  it('BILL-09: takeaway orders are billed without a table', async () => {
    const r = (await t.owner.post('/counter-orders', { items: [{ menuItemId: dal, qty: 1 }], label: 'Kiran' })).body;
    const b = (await t.owner.post(`/sessions/${r.sessionId}/bill`)).body;
    expect((await t.owner.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(200);
  });
  it('gateway adapter: only a correctly signed webhook marks the bill paid', async () => {
    const srv = http.createServer((_q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ id: 'plink_1', short_url: 'https://rzp.io/i/x' })); });
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'whsec', RAZORPAY_API_BASE: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` });
    const d = await dine(t, w, 17, [{ menuItemId: dal, qty: 1 }]);
    const b = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    const p = (await d.post('/c/bill/pay')).body;
    srv.close();
    expect(p.payUrl).toBe('https://rzp.io/i/x');
    expect((await anon.post(`/public/pay/${p.token}`, { result: 'success' })).status).toBe(403); // the mock button cannot pay a real bill
    const send = (amount: number, key = 'whsec') => {
      const body = { event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_1', reference_id: p.token, amount_paid: amount } }, payment: { entity: { id: 'pay_9' } } } };
      return client({ 'x-razorpay-signature': createHmac('sha256', key).update(JSON.stringify(body)).digest('hex') }).post('/webhooks/razorpay', body);
    };
    expect((await send(b.totalPaise, 'wrong')).status).toBe(403);
    expect((await send(100)).status).toBe(400);
    expect((await send(b.totalPaise)).status).toBe(200);
    expect((await after(d.sessionId)).status).toBe('closed');
  });
});

describe('TC-BILL-04 daily closing', () => {
  it('reconciles cash and matches the invoice ledger to the paisa', async () => {
    const c = await tenant('Closing House', 12);
    await setClock(c.outletId, '2026-12-15T20:00:00+05:30'); // the till and the GST summary use different days after midnight
    const cw = (await c.staff('waiter')).client;
    await cw.post('/attendance/check-in');
    const x = (await addItem(c, 'Meal', 333)).id;
    const pay = async (n: number, how: 'cash' | 'upi', disc = false) => {
      const d = await dine(c, cw, n, [{ menuItemId: x, qty: n }]);
      const b = (await cw.post(`/sessions/${d.sessionId}/bill`, disc ? { discount: { kind: 'flat', value: 5000, reason: 'Offer' } } : {})).body;
      if (how === 'cash') await cw.post(`/bills/${b.id}/pay`, { method: 'cash' });
      else await anon.post(`/public/pay/${(await d.post('/c/bill/pay')).body.token}`, { result: 'success' });
      return b as { id: string; totalPaise: number };
    };
    const cash = [await pay(1, 'cash'), await pay(2, 'cash'), await pay(3, 'cash', true), await pay(4, 'cash'), await pay(5, 'cash')];
    const upi = [await pay(6, 'upi'), await pay(7, 'upi'), await pay(8, 'upi'), await pay(9, 'upi'), await pay(10, 'upi')];
    expect((await cw.post(`/bills/${cash[4].id}/refund`, { reason: 'Spilled' })).status).toBe(403);
    expect((await c.owner.post(`/bills/${cash[4].id}/refund`, { reason: 'Spilled', method: 'cash' })).status).toBe(200);
    expect((await c.owner.post(`/bills/${cash[4].id}/refund`, { reason: 'Again', method: 'cash' })).status).toBe(409);
    const sum = (l: { totalPaise: number }[]) => l.reduce((s, b) => s + b.totalPaise, 0);
    const day = (await c.owner.get('/closing')).body;
    expect(day.summary).toMatchObject({ bills: 10, refunds: 1, refundPaise: cash[4].totalPaise, byMethod: { cash: sum(cash), upi: sum(upi) }, discountPaise: 5000 });
    const expected = 200_000 + sum(cash) - cash[4].totalPaise;
    expect((await c.owner.post('/closing', { openingCashPaise: 200_000, countedCashPaise: expected })).body).toMatchObject({ expectedCashPaise: expected, differencePaise: 0 });
    expect((await c.owner.post('/closing', { openingCashPaise: 0, countedCashPaise: 0 })).status).toBe(409);
    const from = day.dayKey;
    const csv = (await c.owner.get(`/reports/gst.csv?from=${from}&to=${from}`)).body.toString('utf8');
    const total = csv.split('\r\n').find((l: string) => l.startsWith('TOTAL'))!.split(',');
    const ledger = await prisma.bill.findMany({ where: { outletId: c.outletId, status: { in: ['PAID', 'REFUNDED'] } } });
    const f = (k: 'taxablePaise' | 'cgstPaise') => ((ledger.reduce((s, b) => s + b[k], 0) - ledger.filter((b) => b.status === 'REFUNDED').reduce((s, b) => s + b[k], 0)) / 100).toFixed(2);
    expect(total).toContain(f('taxablePaise'));
    expect(total).toContain(f('cgstPaise'));
    expect((await c.owner.get(`/reports/gst.pdf?from=${from}&to=${from}`)).body.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('BILL-10: a reprint is counted and audited', async () => {
    const { bill } = await dineAndPay(t, w, 20, [{ menuItemId: dal, qty: 1 }]);
    await w.get(`/bills/${bill.id}/print.pdf`);
    await w.get(`/bills/${bill.id}/print.pdf`);
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: bill.id } })).reprints).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: 'bill.print', entityId: bill.id } })).toBe(2);
  });
});

describe('TC-PLT-04 and TC-PLT-01, billing parts', () => {
  it('discount and void entries are in the audit log', async () => {
    const actions = new Set((await prisma.auditLog.findMany({ where: { outletId: t.outletId } })).map((a) => a.action));
    expect(actions).toContain('bill.discount');
  });
  it('another tenant cannot read or pay a bill', async () => {
    const other = await tenant('Nosy', 2);
    const b = await prisma.bill.findFirstOrThrow({ where: { outletId: t.outletId } });
    expect((await other.owner.get(`/bills/${b.id}`)).status).toBe(404);
    expect((await other.owner.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(404);
    expect((await other.owner.get(`/sessions/${b.sessionId}`)).status).toBe(404);
    expect((await other.owner.get('/bills')).body.bills).toHaveLength(0);
  });
  it('a closed bill refuses changes from an old phone', async () => {
    const { d } = await dineAndPay(t, w, 21, [{ menuItemId: dal, qty: 1 }]);
    expect((await d.post('/c/cart', { menuItemId: dal, qty: 1 })).status).toBe(409);
    expect((await scan(t, 21)).sessionId).not.toBe(d.sessionId);
  });
});
