import { beforeAll, describe, expect, it } from 'vitest';
import { escalateAlerts } from '@/server/modules/alerts';
import { setTableState } from '@/server/modules/table-state';
import { addItem, advance, dine, order, prisma, scan, setClock, tenant, type Tenant } from '../helpers';

type S = Awaited<ReturnType<Tenant['staff']>>;
const alertsFor = (t: Tenant, kind: string) => prisma.alert.findMany({ where: { outletId: t.outletId, kind }, orderBy: { createdAt: 'asc' } });
const tableId = (t: Tenant, n: number) => t.tables.find((x) => x.number === n)!.id;

describe('MENU menu management', () => {
  let t: Tenant;
  beforeAll(async () => { t = await tenant('Menu House', 4); await setClock(t.outletId, '2026-12-10T20:00:00+05:30'); });

  it('MENU-01 every listed field survives a save and reaches the guest menu', async () => {
    await addItem(t, 'Prawn Fry', 320, { diet: 'nonveg', allergens: ['shellfish', 'mustard'], spiceLevel: 3, gstBp: 500, hsn: '996331', descEn: 'Crisp prawns' });
    const d = await scan(t, 1);
    const item = (await d.get('/c/menu')).body.categories.flatMap((c: { items: object[] }) => c.items).find((i: { name: string }) => i.name === 'Prawn Fry');
    expect(item).toMatchObject({ pricePaise: 32_000, diet: 'nonveg', allergens: ['shellfish', 'mustard'], spiceLevel: 3, gstBp: 500, descEn: 'Crisp prawns', soldOut: false });
  });
  it('MENU-02 a dish with sizes cannot be ordered without choosing one, and add-ons are priced in', async () => {
    const i = await addItem(t, 'Paneer Tikka', 260, { variants: [{ name: 'Half', pricePaise: 15_000 }, { name: 'Full', pricePaise: 26_000 }], addOns: [{ name: 'Extra mint', pricePaise: 2_000 }] });
    const d = await scan(t, 1);
    expect((await d.post('/c/cart', { menuItemId: i.id, qty: 1 })).status).toBe(400);
    await d.post('/c/cart', { menuItemId: i.id, qty: 2, variantId: i.variants[0].id, addOnIds: [i.addOns[0].id] });
    expect((await d.get('/c/state')).body.cart.subtotalPaise).toBe(34_000);
  });
  it('MENU-03 a breakfast-only dish cannot be ordered at dinner', async () => {
    const i = await addItem(t, 'Idli', 60, { menuPeriods: ['breakfast'] });
    const d = await scan(t, 2);
    expect((await d.post('/c/cart', { menuItemId: i.id, qty: 1 })).status).toBeGreaterThanOrEqual(400);
  });
  it('MENU-07 editing a price from the menu screen keeps the half-plate recipe size', async () => {
    const i = await addItem(t, 'Dal Tadka', 180, { variants: [{ name: 'Half', pricePaise: 11_000, recipeMult: 0.5 }, { name: 'Full', pricePaise: 18_000 }] });
    // The exact shape src/app/app/menu/page.tsx sends: sizes with name and price only.
    await t.owner.patch(`/menu/items/${i.id}`, { variants: [{ name: 'Half', pricePaise: 12_000 }, { name: 'Full', pricePaise: 18_000 }] });
    expect(await prisma.variant.findFirstOrThrow({ where: { itemId: i.id, name: 'Half' } })).toMatchObject({ recipeMult: 0.5, pricePaise: 12_000, id: i.variants[0].id });
  });
  it('MENU-02 sizes and add-ons can be renamed, removed and added without disturbing the others', async () => {
    const i = await addItem(t, 'Kheer', 90, { variants: [{ name: 'Cup', pricePaise: 5_000, recipeMult: 0.5 }, { name: 'Bowl', pricePaise: 9_000 }], addOns: [{ name: 'Nuts', pricePaise: 2_000 }, { name: 'Saffron', pricePaise: 3_000 }] });
    const r = (await t.owner.patch(`/menu/items/${i.id}`, { variants: [{ id: i.variants[0].id, name: 'Small cup', pricePaise: 5_500 }, { name: 'Family', pricePaise: 20_000, recipeMult: 3 }], addOns: [{ name: 'Nuts', pricePaise: 2_500 }] })).body;
    expect(r.variants.map((v: { id: string; name: string; recipeMult: number }) => [v.name, v.recipeMult, v.id === i.variants[0].id])).toEqual([['Small cup', 0.5, true], ['Family', 3, false]]);
    expect(r.addOns).toMatchObject([{ id: i.addOns[0].id, name: 'Nuts', pricePaise: 2_500 }]);
  });
});

describe('QR table ordering', () => {
  let t: Tenant, w: S, tea: string, dosa: string;
  beforeAll(async () => {
    t = await tenant('QR House', 10); await setClock(t.outletId, '2026-12-10T12:00:00+05:30');
    w = await t.staff('waiter', 'Wasim'); await w.client.post('/attendance/check-in');
    tea = (await addItem(t, 'Tea', 20)).id; dosa = (await addItem(t, 'Dosa', 90)).id;
  });
  it('QR-03 one dish selling out does not stop the guest ordering the rest of the cart', async () => {
    const d = await scan(t, 1);
    await d.post('/c/cart', { menuItemId: tea, qty: 1 }); await d.post('/c/cart', { menuItemId: dosa, qty: 1 });
    await t.owner.patch(`/menu/items/${dosa}`, { available: false });
    const cart = (await d.get('/c/state')).body.cart, gone = cart.lines.find((l: { soldOut: boolean }) => l.soldOut);
    expect(gone, 'the sold-out dish is shown, so the guest can take it off').toMatchObject({ name: 'Dosa', qty: 1 }); expect(cart.subtotalPaise).toBe(2_000);
    expect((await d.patch(`/c/cart/${gone.id}`, { qty: 0 })).status).toBe(200);
    const placed = await d.post('/c/orders', { idempotencyKey: 'soldout' });
    await t.owner.patch(`/menu/items/${dosa}`, { available: true });
    expect(placed.status, placed.body.error).toBe(200);
  });
  it('QR-04 the guest sees Placed, Waiter confirming, Preparing, Ready, Served in that order', async () => {
    const d = await scan(t, 2), id = await order(d, [{ menuItemId: tea, qty: 1 }]), seen: string[] = [];
    const look = async () => seen.push((await d.get('/c/state')).body.orders[0].status);
    await look();
    const a = (await alertsFor(t, 'new_order')).find((x) => x.orderId === id)!;
    await w.client.post(`/alerts/${a.id}/ack`); await look();
    const { ticketId } = (await w.client.post(`/orders/${id}/confirm`)).body; await look();
    await t.owner.post(`/tickets/${ticketId}/status`, { status: 'PREPARING' });
    await t.owner.post(`/tickets/${ticketId}/status`, { status: 'READY' }); await look();
    await w.client.post(`/tickets/${ticketId}/status`, { status: 'SERVED' }); await look();
    expect(seen).toEqual(['placed', 'confirming', 'preparing', 'ready', 'served']);
  });
  it('QR-05 items added after the bill was made land on one new bill', async () => {
    const d = await dine(t, w.client, 3, [{ menuItemId: tea, qty: 2 }]);
    const b1 = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body;
    const id = await order(d, [{ menuItemId: dosa, qty: 1 }]); await w.client.post(`/orders/${id}/confirm`);
    const b2 = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body;
    expect(b2.subtotalPaise).toBe(13_000); expect(b2.invoiceNo).not.toBe(b1.invoiceNo);
    expect(await prisma.bill.count({ where: { sessionId: d.sessionId, status: 'ISSUED' } })).toBe(1);
  });
  it('QR-07 the phone is optional and a bad number is refused', async () => {
    const d = await scan(t, 4);
    for (const phone of ['12345', 'abcdefghij', '0000000000']) expect((await d.post('/c/customer', { phone })).status, phone).toBe(400);
    await order(d, [{ menuItemId: tea, qty: 1 }]);
  });
  it('QR-08 a guest who scans the next day does not get the last guest’s cart or phone number', async () => {
    const first = await scan(t, 5);
    await first.post('/c/cart', { menuItemId: dosa, qty: 3 });
    await first.post('/c/customer', { phone: '9811122233' });
    await advance(t.outletId, 26 * 3600); // left without ordering; nobody touches the table map
    const next = await scan(t, 5), s = (await next.get('/c/state')).body;
    await advance(t.outletId, -26 * 3600);
    expect({ cart: s.cart.lines.length, customer: s.customer }).toEqual({ cart: 0, customer: null });
  });
  it('QR-08 a friend who scans 20 minutes later still shares the cart, and a table with an order is never reset', async () => {
    const first = await scan(t, 6); await first.post('/c/cart', { menuItemId: dosa, qty: 1 }); await advance(t.outletId, 20 * 60);
    expect((await scan(t, 6)).sessionId).toBe(first.sessionId);
    await order(first, [{ menuItemId: tea, qty: 1 }]); await advance(t.outletId, 5 * 3600); const later = await scan(t, 6); await advance(t.outletId, -5 * 3600 - 20 * 60);
    expect(later.sessionId).toBe(first.sessionId);
  });
  it('QR-08 when the camera sees the guests leave without ordering, their session ends', async () => {
    const d = await scan(t, 7); await d.post('/c/customer', { phone: '9811122244' });
    await (await t.ctx()).tx((c) => setTableState(c, tableId(t, 7), 'occupied', 'camera')); await (await t.ctx()).tx((c) => setTableState(c, tableId(t, 7), 'vacated_needs_cleaning', 'camera'));
    expect((await scan(t, 7)).sessionId).not.toBe(d.sessionId);
  });
  it('QR-08 a token signed for one table does not open another', async () => {
    const [a, b] = [t.tables[0].qrToken.split('.'), t.tables[1].qrToken.split('.')];
    const { anon } = await import('../helpers');
    expect((await anon.post(`/t/${[a[0], b[1], a[2], a[3]].join('.')}/session`)).status).toBe(400);
  });
});

describe('ORD routing, waiter app, kitchen', () => {
  let t: Tenant, a: S, b: S, m: S, tea: string;
  beforeAll(async () => {
    t = await tenant('Order House', 12); await setClock(t.outletId, '2026-12-10T19:00:00+05:30');
    a = await t.staff('waiter', 'Asif'); b = await t.staff('waiter', 'Bala'); m = await t.staff('manager', 'Meena', { pin: '4321' });
    tea = (await addItem(t, 'Tea', 20)).id;
  });
  it('ORD-01 equal waiters take turns', async () => {
    await a.client.post('/attendance/check-in'); await b.client.post('/attendance/check-in');
    for (const n of [1, 2, 3, 4]) await order(await scan(t, n), [{ menuItemId: tea, qty: 1 }]);
    const who = (await alertsFor(t, 'new_order')).map((x) => x.targetStaffId);
    expect(who.filter((x) => x === a.id)).toHaveLength(2); expect(who.filter((x) => x === b.id)).toHaveLength(2);
  });
  it('ORD-01 + STF-03 a waiter the manager marked present gets orders', async () => {
    const x = await tenant('Marked House', 2); await setClock(x.outletId, '2026-12-10T19:00:00+05:30');
    const w = await x.staff('waiter', 'Wahid'); await w.client.get('/me');
    expect((await x.owner.put('/attendance', { staffId: w.id, dayKey: '2026-12-10', status: 'present' })).status).toBe(200);
    await order(await scan(x, 1), [{ menuItemId: (await addItem(x, 'Tea', 20)).id, qty: 1 }]);
    expect((await alertsFor(x, 'new_order'))[0]).toMatchObject({ targetStaffId: w.id });
  });
  it('ORD-01 a waiter on the evening shift still gets orders after midnight', async () => {
    const x = await tenant('Late House', 2); await setClock(x.outletId, '2026-12-10T19:00:00+05:30');
    const w = await x.staff('waiter', 'Wahid'); await w.client.post('/attendance/check-in');
    await setClock(x.outletId, '2026-12-11T00:20:00+05:30');
    await order(await scan(x, 1), [{ menuItemId: (await addItem(x, 'Tea', 20)).id, qty: 1 }]);
    expect((await alertsFor(x, 'new_order'))[0]).toMatchObject({ targetStaffId: w.id });
  });
  it('ORD-01 someone who forgot to check out last night is not on shift the next morning', async () => {
    const x = await tenant('Morning House', 2); await setClock(x.outletId, '2026-12-10T19:00:00+05:30');
    const w = await x.staff('waiter', 'Wahid'); await w.client.post('/attendance/check-in'); await setClock(x.outletId, '2026-12-11T09:00:00+05:30');
    expect((await w.client.get('/waiter/state')).body.onShift).toBe(false);
  });
  it('STF-03 a waiter the manager marks absent stops getting orders', async () => {
    const x = await tenant('Absent House', 2); await setClock(x.outletId, '2026-12-10T19:00:00+05:30'); const w = await x.staff('waiter', 'Wahid'); await w.client.post('/attendance/check-in');
    await x.owner.put('/attendance', { staffId: w.id, dayKey: '2026-12-10', status: 'absent' }); expect((await w.client.get('/waiter/state')).body.onShift).toBe(false);
  });
  it('ORD-04 with one waiter on shift, an unanswered alert goes straight to the manager after one timeout', async () => {
    const x = await tenant('Solo House', 2), w = await x.staff('waiter', 'Solo'); await x.staff('manager', 'Mina'); await w.client.post('/attendance/check-in');
    await order(await scan(x, 1), [{ menuItemId: (await addItem(x, 'Tea', 20)).id, qty: 1 }]);
    await advance(x.outletId, 61); await escalateAlerts(await x.ctx());
    expect((await alertsFor(x, 'new_order'))[0]).toMatchObject({ targetRole: 'manager', status: 'open' });
    expect(await prisma.message.count({ where: { outletId: x.outletId, type: 'manager_alert' } })).toBe(1);
  });
  it('ORD-05 the waiter can change the order at the table and the change is on record', async () => {
    const extra = (await addItem(t, 'Samosa', 30)).id, d = await scan(t, 5), id = await order(d, [{ menuItemId: tea, qty: 2 }]);
    expect((await a.client.post(`/orders/${id}/confirm`, { items: [{ menuItemId: tea, qty: 3, notes: 'less sugar' }, { menuItemId: extra, qty: 1 }] })).status).toBe(200);
    const k = (await t.owner.get('/kds')).body.tickets.find((z: { orderId: string }) => z.orderId === id);
    expect(k.items.map((i: { name: string; qty: number; notes: string }) => [i.name, i.qty, i.notes])).toEqual([['Tea', 3, 'less sugar'], ['Samosa', 1, '']]);
    expect(await prisma.auditLog.count({ where: { outletId: t.outletId, action: 'order.edited_at_table', entityId: id } })).toBe(1);
  });
  it('ORD-08 "ready" reaches someone on shift when the table’s waiter has gone home', async () => {
    const d = await scan(t, 6), id = await order(d, [{ menuItemId: tea, qty: 1 }]);
    const { ticketId } = (await a.client.post(`/orders/${id}/confirm`)).body;
    await t.owner.post(`/tickets/${ticketId}/status`, { status: 'PREPARING' });
    await a.client.post('/attendance/check-out');
    await t.owner.post(`/tickets/${ticketId}/status`, { status: 'READY' });
    const r = (await alertsFor(t, 'order_ready')).at(-1)!;
    await a.client.post('/attendance/check-in');
    expect(r.targetStaffId, 'the alert went only to a waiter who has checked out').not.toBe(a.id);
  });
  it('ORD-08 a "ready" alert nobody answers moves on, like a new order does', async () => {
    const x = await tenant('Ready House', 2), w = await x.staff('waiter', 'Solo'); await w.client.post('/attendance/check-in');
    const id = await order(await scan(x, 1), [{ menuItemId: (await addItem(x, 'Tea', 20)).id, qty: 1 }]), { ticketId } = (await w.client.post(`/orders/${id}/confirm`)).body;
    for (const status of ['PREPARING', 'READY']) await x.owner.post(`/tickets/${ticketId}/status`, { status });
    expect((await alertsFor(x, 'order_ready'))[0]).toMatchObject({ targetStaffId: w.id }); await advance(x.outletId, 61); await escalateAlerts(await x.ctx());
    expect((await alertsFor(x, 'order_ready'))[0]).toMatchObject({ targetRole: 'manager', status: 'open' });
  });
  it('ORD-11 a takeaway order with everything cancelled leaves the list', async () => {
    const { sessionId } = (await m.client.post('/counter-orders', { items: [{ menuItemId: tea, qty: 1 }] })).body, i = await prisma.orderItem.findFirstOrThrow({ where: { order: { sessionId } } });
    await m.client.post(`/order-items/${i.id}/void`, { reason: 'Changed mind' }); expect((await m.client.get('/waiter/state')).body.takeaway).toEqual([]);
  });
  it('ORD-11 after every item is cancelled the table can be freed', async () => {
    const d = await scan(t, 7), id = await order(d, [{ menuItemId: tea, qty: 1 }]);
    await a.client.post(`/orders/${id}/confirm`);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id } });
    expect((await a.client.post(`/order-items/${item.id}/void`, { reason: 'Guest left', pin: '4321' })).status).toBe(200);
    const bill = await a.client.post(`/sessions/${d.sessionId}/bill`), free = await m.client.post(`/tables/${tableId(t, 7)}/state`, { state: 'vacant_clean' });
    expect(free.status, `bill: "${bill.body.error}"; free the table: "${free.body.error}"`).toBe(200);
  });
  it('ORD-11 a fully cancelled order is not shown as still being cooked', async () => {
    const d = await scan(t, 10), id = await order(d, [{ menuItemId: tea, qty: 1 }]); await a.client.post(`/orders/${id}/confirm`);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id } }); await m.client.post(`/order-items/${item.id}/void`, { reason: 'Guest left' });
    expect((await d.get('/c/state')).body.orders.find((o: { id: string }) => o.id === id).status).toBe('cancelled');
  });
  it('ORD-11 cancelling needs a reason', async () => {
    const d = await scan(t, 8), id = await order(d, [{ menuItemId: tea, qty: 1 }]); await a.client.post(`/orders/${id}/confirm`);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id } });
    expect((await m.client.post(`/order-items/${item.id}/void`, { reason: ' ' })).status).toBe(400);
  });
  it('ORD-10 the table map follows the order and the bill', async () => {
    const state = async () => (await a.client.get('/waiter/state')).body.tables.find((x: { number: number }) => x.number === 9).state;
    const was = await state(), d = await dine(t, a.client, 9, [{ menuItemId: tea, qty: 1 }]), during = await state();
    const bill = (await a.client.post(`/sessions/${d.sessionId}/bill`)).body; await a.client.post(`/bills/${bill.id}/pay`, { method: 'cash' });
    expect([was, during, await state()]).toEqual(['vacant_clean', 'occupied', 'vacated_needs_cleaning']);
  });
});
