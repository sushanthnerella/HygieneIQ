import { beforeAll, describe, expect, it } from 'vitest';
import { subscribe } from '@/server/bus';
import { escalateAlerts } from '@/server/modules/alerts';
import { addItem, advance, order, prisma, scan, tenant, type Tenant } from '../helpers';

type S = Awaited<ReturnType<Tenant['staff']>>;
let t: Tenant, A: S, B: S, C: S, dal: string, naan: string;
const alertFor = (orderId: string) => prisma.alert.findFirstOrThrow({ where: { orderId, kind: 'new_order' } });

beforeAll(async () => {
  t = await tenant('Route House', 12);
  [A, B, C] = [await t.staff('waiter', 'Anil'), await t.staff('waiter', 'Bala'), await t.staff('waiter', 'Chitra')];
  dal = (await addItem(t, 'Dal', 180)).id;
  naan = (await addItem(t, 'Naan', 40)).id;
  const ids = (a: number, b: number) => t.tables.filter((x) => x.number >= a && x.number <= b).map((x) => x.id);
  await t.owner.put(`/staff/${A.id}/tables`, { tableIds: ids(1, 6) });
  await t.owner.put(`/staff/${B.id}/tables`, { tableIds: ids(7, 12) });
  await t.owner.put(`/staff/${C.id}/tables`, { tableIds: ids(7, 12) });
  for (const w of [A, B, C]) await w.client.post('/attendance/check-in');
});

describe('TC-ORD-01 waiter assignment', () => {
  it('uses the section first, then the least-loaded waiter', async () => {
    // B already serves two tables.
    for (const n of [11, 12]) {
      const d = await scan(t, n);
      const id = await order(d, [{ menuItemId: dal, qty: 1 }]);
      await prisma.alert.updateMany({ where: { orderId: id }, data: { targetStaffId: B.id } });
      await prisma.tableSession.update({ where: { id: d.sessionId }, data: { waiterStaffId: B.id } });
    }
    expect((await alertFor(await order(await scan(t, 3), [{ menuItemId: dal, qty: 1 }]))).targetStaffId).toBe(A.id);
    expect((await alertFor(await order(await scan(t, 8), [{ menuItemId: dal, qty: 1 }]))).targetStaffId).toBe(C.id);
  });
  it('falls back to another on-shift waiter when the section waiter is off', async () => {
    await A.client.post('/attendance/check-out');
    const a = await alertFor(await order(await scan(t, 2), [{ menuItemId: dal, qty: 1 }]));
    expect([B.id, C.id]).toContain(a.targetStaffId);
    await A.client.post('/attendance/check-in');
  });
});

describe('TC-ORD-02 ringing alert and mock call', () => {
  it('publishes a realtime event at once and logs a voice call with the table number', async () => {
    const seen: string[] = [];
    const off = subscribe(t.outletId, (e) => seen.push(e.type));
    const id = await order(await scan(t, 7), [{ menuItemId: dal, qty: 2 }, { menuItemId: naan, qty: 1 }]);
    off();
    expect(seen).toContain('alert');
    const a = await alertFor(id);
    expect(a).toMatchObject({ ringing: true, status: 'open', title: 'Table 7: new order (3 items)' });
    const calls = await prisma.message.findMany({ where: { outletId: t.outletId, channel: 'voice_call' }, orderBy: { createdAt: 'desc' } });
    expect(calls[0].payload).toMatchObject({ tableNumber: 7 });
    expect(calls[0].body).toContain('Table 7');
  });
});

describe('TC-ORD-03 escalation', () => {
  it('goes to a backup waiter, then to the manager', async () => {
    await t.owner.patch('/outlet/settings', { settings: { ackTimeoutSec: 5 } });
    const id = await order(await scan(t, 4), [{ menuItemId: dal, qty: 1 }]);
    expect((await alertFor(id)).targetStaffId).toBe(A.id);
    await escalateAlerts(await t.ctx());
    expect((await alertFor(id)).targetStaffId).toBe(A.id); // not due yet
    await advance(t.outletId, 6);
    await escalateAlerts(await t.ctx());
    const second = await alertFor(id);
    expect([B.id, C.id]).toContain(second.targetStaffId);
    expect(second).toMatchObject({ level: 1, status: 'open' });
    await advance(t.outletId, 6);
    await escalateAlerts(await t.ctx());
    expect(await alertFor(id)).toMatchObject({ level: 2, targetRole: 'manager', targetStaffId: null, status: 'open' });
    const m = await t.staff('manager', 'Meera');
    expect((await m.client.get('/waiter/state')).body.alerts.some((a: { orderId: string }) => a.orderId === id)).toBe(true);
  });
  it('acknowledging stops the clock and tells the customer', async () => {
    const d = await scan(t, 5);
    const id = await order(d, [{ menuItemId: dal, qty: 1 }]);
    const a = await alertFor(id);
    expect((await B.client.post(`/alerts/${a.id}/ack`)).status).toBe(403); // not Bala's alert
    expect((await A.client.post(`/alerts/${a.id}/ack`)).status).toBe(200);
    await advance(t.outletId, 60);
    await escalateAlerts(await t.ctx());
    expect((await alertFor(id)).status).toBe('acked');
    expect((await d.get('/c/state')).body.orders.at(-1).status).toBe('confirming');
  });
});

describe('TC-ORD-04 confirm and edit at the table', () => {
  it('sends the edited order to the kitchen', async () => {
    const d = await scan(t, 7);
    const id = await order(d, [{ menuItemId: dal, qty: 2 }]);
    const r = await C.client.post(`/orders/${id}/confirm`, { items: [{ menuItemId: dal, qty: 3 }, { menuItemId: naan, qty: 1, notes: 'butter' }] });
    expect(r.status).toBe(200);
    expect((await d.get('/c/state')).body.orders.at(-1).status).toBe('preparing');
    const tk = (await t.owner.get('/kds')).body.tickets.find((x: { id: string }) => x.id === r.body.ticketId);
    expect(tk).toMatchObject({ tableNumber: 7, status: 'NEW' });
    expect(tk.items.map((i: { name: string; qty: number }) => [i.name, i.qty])).toEqual([['Dal', 3], ['Naan', 1]]);
    expect((await C.client.post(`/orders/${id}/confirm`)).status).toBe(409);
  });
  it('ORD-06: the waiter can add items directly', async () => {
    const d = await scan(t, 7);
    const r = await C.client.post(`/sessions/${d.sessionId}/orders`, { items: [{ menuItemId: naan, qty: 2 }] });
    expect(r.status).toBe(200);
    expect((await t.owner.get('/kds')).body.tickets.some((x: { id: string }) => x.id === r.body.ticketId)).toBe(true);
  });
  it('ticket numbers are unique and sequential when confirmed together', async () => {
    const ids: string[] = [];
    for (const n of [1, 2, 3, 4]) ids.push(await order(await scan(t, n), [{ menuItemId: naan, qty: 1 }]));
    const rs = await Promise.all(ids.map((id) => A.client.post(`/orders/${id}/confirm`)));
    const nums = rs.map((r) => r.body.ticketNumber).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(4);
    expect(nums[3] - nums[0]).toBe(3);
  });
});

describe('TC-ORD-05 kitchen display', () => {
  it('moves New, Preparing, Ready, Served, flags lateness and notifies the waiter', async () => {
    const d = await scan(t, 9);
    const id = await order(d, [{ menuItemId: dal, qty: 1 }]);
    const { ticketId } = (await C.client.post(`/orders/${id}/confirm`)).body;
    const k = (await t.staff('kitchen', 'Chef')).client;
    const get = async () => (await k.get('/kds')).body.tickets.find((x: { id: string }) => x.id === ticketId);
    expect((await get()).sla).toBe('ok');
    expect((await k.post(`/tickets/${ticketId}/status`, { status: 'READY' })).status).toBe(409); // cannot skip Preparing
    await k.post(`/tickets/${ticketId}/status`, { status: 'PREPARING' });
    await advance(t.outletId, 12 * 60);
    expect((await get()).sla).toBe('warn');
    await advance(t.outletId, 5 * 60);
    expect((await get()).sla).toBe('late');
    expect((await k.post(`/tickets/${ticketId}/status`, { status: 'SERVED' })).status).toBe(403);
    await k.post(`/tickets/${ticketId}/status`, { status: 'READY' });
    expect((await d.get('/c/state')).body.orders.at(-1).status).toBe('ready');
    const ready = await prisma.alert.findFirstOrThrow({ where: { orderId: id, kind: 'order_ready' } });
    expect(ready).toMatchObject({ title: 'Table 9: order ready', targetStaffId: C.id });
    await C.client.post(`/tickets/${ticketId}/status`, { status: 'SERVED' });
    expect((await d.get('/c/state')).body.orders.at(-1).status).toBe('served');
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: ready.id } })).status).toBe('resolved');
  });
});

describe('TC-ORD-06 void needs a manager PIN', () => {
  it('blocks a waiter without the PIN and audits the approver', async () => {
    const m = await t.staff('manager', 'Farah', { pin: '4321' });
    const d = await scan(t, 10);
    const id = await order(d, [{ menuItemId: dal, qty: 1 }, { menuItemId: naan, qty: 2 }]);
    await C.client.post(`/orders/${id}/confirm`);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id, name: 'Naan' } });
    expect((await C.client.post(`/order-items/${item.id}/void`, { reason: 'Wrong item' })).status).toBe(403);
    expect((await C.client.post(`/order-items/${item.id}/void`, { reason: 'Wrong item', pin: '0000' })).status).toBe(403);
    expect((await C.client.post(`/order-items/${item.id}/void`, { pin: '4321' })).status).toBe(400);
    expect((await C.client.post(`/order-items/${item.id}/void`, { reason: 'Wrong item', pin: '4321' })).status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { outletId: t.outletId, action: 'order.void_item', entityId: item.id } });
    expect(log.after).toMatchObject({ reason: 'Wrong item', approvedBy: 'Farah' });
    expect(log.actorName).toContain('Chitra');
    void m;
    expect((await d.get('/c/state')).body.runningTotalPaise).toBe(18000);
  });
  it('locks PIN entry after repeated wrong guesses', async () => {
    const item = await prisma.orderItem.findFirstOrThrow({ where: { outletId: t.outletId, name: 'Dal', status: 'active' } });
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await B.client.post(`/order-items/${item.id}/void`, { reason: 'x', pin: `99${i}0` })).status);
    expect(codes.at(-1)).toBe(429);
  });
});
