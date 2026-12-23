import { beforeAll, describe, expect, it } from 'vitest';
import { addItem, anon, dine, order, prisma, scan, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, roti: string, dal: string, paneer: Awaited<ReturnType<typeof addItem>>;
beforeAll(async () => {
  t = await tenant('QR House', 12);
  w = (await t.staff('waiter', 'Ravi')).client;
  await w.post('/attendance/check-in');
  roti = (await addItem(t, 'Roti', 20)).id;
  dal = (await addItem(t, 'Dal Tadka', 180)).id;
  paneer = await addItem(t, 'Paneer Tikka', 260, { variants: [{ name: 'Half', pricePaise: 16000 }, { name: 'Full', pricePaise: 26000 }], addOns: [{ name: 'Mint', pricePaise: 2000 }] });
});

describe('TC-QR-01 scan to cart', () => {
  it('starts a session with no login, adds three items with a note and places the order', async () => {
    const started = performance.now();
    const d = await scan(t, 7);
    const menu = await d.get('/c/menu');
    expect(performance.now() - started).toBeLessThan(2500);
    expect(menu.body.categories.length).toBeGreaterThan(0);
    await d.post('/c/cart', { menuItemId: paneer.id, variantId: paneer.variants[0].id, addOnIds: [paneer.addOns[0].id], qty: 1, notes: 'less spicy' });
    await d.post('/c/cart', { menuItemId: roti, qty: 4 });
    await d.post('/c/cart', { menuItemId: dal, qty: 1 });
    const cart = (await d.get('/c/state')).body.cart;
    expect(cart.lines).toHaveLength(3);
    expect(cart.subtotalPaise).toBe(18000 + 8000 + 18000);
    const r = await d.post('/c/orders', { idempotencyKey: 'abc' });
    expect(r.status).toBe(200);
    const s = (await d.get('/c/state')).body;
    expect(s.table.number).toBe(7);
    expect(s.orders).toHaveLength(1);
    expect(s.orders[0]).toMatchObject({ status: 'placed' });
    expect(s.orders[0].items.find((i: { name: string }) => i.name === 'Paneer Tikka')).toMatchObject({ variantName: 'Half', notes: 'less spicy', unitPricePaise: 18000 });
    expect(s.cart.lines).toHaveLength(0);
  });
  it('a repeated submit with the same key does not place a second order', async () => {
    const d = await scan(t, 6);
    await d.post('/c/cart', { menuItemId: dal, qty: 1 });
    const a = await d.post('/c/orders', { idempotencyKey: 'same' });
    const b = await d.post('/c/orders', { idempotencyKey: 'same' });
    expect(b.body.orderId).toBe(a.body.orderId);
  });
  it('QR-02: two phones at one table share the session and the cart', async () => {
    const [a, b] = [await scan(t, 5), await scan(t, 5)];
    expect(a.sessionId).toBe(b.sessionId);
    await Promise.all([a.post('/c/cart', { menuItemId: dal, qty: 1 }), b.post('/c/cart', { menuItemId: roti, qty: 2 })]);
    expect((await a.get('/c/state')).body.cart.lines).toHaveLength(2);
  });
  it('prices come from the server and sold-out dishes are refused', async () => {
    const d = await scan(t, 4);
    await d.post('/c/cart', { menuItemId: dal, qty: 1, unitPricePaise: 1 });
    expect((await d.get('/c/state')).body.cart.subtotalPaise).toBe(18000);
    const gone = await addItem(t, 'Gone', 50, { available: false });
    expect((await d.post('/c/cart', { menuItemId: gone.id, qty: 1 })).status).toBe(409);
    expect((await d.post('/c/cart', { menuItemId: dal, qty: -3 })).status).toBe(400);
  });
});

describe('TC-QR-02 add items mid-meal', () => {
  it('puts a second ticket on the same session', async () => {
    const d = await dine(t, w, 3, [{ menuItemId: dal, qty: 1 }]);
    const again = await scan(t, 3);
    expect(again.sessionId).toBe(d.sessionId);
    const o2 = await order(again, [{ menuItemId: roti, qty: 2 }]);
    await w.post(`/orders/${o2}/confirm`);
    const s = (await d.get('/c/state')).body;
    expect(s.orders.map((o: { status: string }) => o.status)).toEqual(['served', 'preparing']);
    expect(s.runningTotalPaise).toBe(18000 + 4000);
  });
});

describe('TC-QR-03 call waiter and request bill', () => {
  it('alerts the assigned waiter once per reason', async () => {
    const d = await dine(t, w, 2, [{ menuItemId: dal, qty: 1 }]);
    await d.post('/c/call', { reason: 'waiter' });
    await d.post('/c/call', { reason: 'waiter' });
    await d.post('/c/call', { reason: 'bill' });
    const alerts = (await w.get('/waiter/state')).body.alerts.filter((a: { sessionId: string; status: string }) => a.sessionId === d.sessionId && a.status === 'open');
    expect(alerts.map((a: { kind: string }) => a.kind).sort()).toEqual(['call_waiter', 'request_bill']);
    expect(alerts[0]).toMatchObject({ priority: 'high', ringing: true });
    expect(alerts.every((a: { title: string }) => a.title.includes('Table 2'))).toBe(true);
  });
});

describe('TC-QR-04 marketing consent', () => {
  it('stores transactional consent only, unless the box is ticked', async () => {
    const d = await scan(t, 8);
    await d.post('/c/customer', { phone: '9848022338' });
    const find = () => prisma.customer.findFirstOrThrow({ where: { outletId: t.outletId, phone: '+919848022338' } });
    expect(await find()).toMatchObject({ consentTransactional: true, consentMarketing: false });
    await d.post('/c/customer', { phone: '9848022338', marketing: true });
    expect((await find()).consentMarketing).toBe(true);
  });
});

describe('TC-QR-05 anti-prank gate and session expiry', () => {
  it('the kitchen sees nothing until a waiter confirms', async () => {
    const k = (await t.staff('kitchen', 'Chef')).client;
    const d = await scan(t, 9);
    const id = await order(d, [{ menuItemId: dal, qty: 1 }]);
    const mine = async () => (await k.get('/kds')).body.tickets.filter((x: { tableNumber: number }) => x.tableNumber === 9);
    expect(await mine()).toHaveLength(0);
    await w.post(`/orders/${id}/confirm`);
    expect(await mine()).toHaveLength(1);
  });
  it('a closed session cannot order; scanning again starts fresh', async () => {
    const d = await scan(t, 10);
    await prisma.tableSession.update({ where: { id: d.sessionId }, data: { status: 'closed', closedAt: new Date() } });
    expect((await d.post('/c/cart', { menuItemId: dal, qty: 1 })).status).toBe(409);
    expect((await d.get('/c/state')).body.session.status).toBe('closed');
    expect((await scan(t, 10)).sessionId).not.toBe(d.sessionId);
  });
  it('blocks more than 10 submits a minute', async () => {
    const d = await scan(t, 11);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await d.post('/c/orders', { idempotencyKey: `s${i}` })).status);
    expect(codes.slice(0, 10)).not.toContain(429);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
  it('a made-up session token is refused', async () => {
    expect((await anon.get('/c/state')).status).toBe(401);
  });
});
