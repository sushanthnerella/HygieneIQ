import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { dispatchDue, sendMessage } from '@/server/messaging';
import { runDaily } from '@/server/worker';
import { addDaysISO, addItem, advance, dine, dineAndPay, order, prisma, scan, setClock, tenant } from './prd-helpers';

describe('Requirements no other test checks', () => {
  it('MSG-05 a WhatsApp failure is retried later and then marked sent', async () => {
    let fail = true; const srv = http.createServer((_q, r) => { r.writeHead(fail ? 500 : 200, { 'content-type': 'application/json' }); r.end(fail ? '{}' : '{"messages":[{"id":"wamid.1"}]}'); }); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: 'p', WHATSAPP_API_BASE: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` });
    try {
      const t = await tenant('Retry House', 1), { id } = (await sendMessage(await t.ctx(), { channel: 'whatsapp', type: 'order_status', to: '+919800000009', vars: { restaurant: 'R', table: 1 } }))!, row = () => prisma.message.findUniqueOrThrow({ where: { id } });
      await dispatchDue(); expect(await row()).toMatchObject({ status: 'retry', attempts: 1 }); expect((await row()).nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
      fail = false; await prisma.message.update({ where: { id }, data: { nextAttemptAt: new Date(0) } }); await dispatchDue(); expect(await row()).toMatchObject({ status: 'sent', providerRef: 'wamid.1' });
    } finally { for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_API_BASE']) delete process.env[k]; srv.close(); }
  });
  it('CMP-02 the calendar comes from a versioned template and follows the frequency the restaurant sets', async () => {
    const t = await tenant('Calendar House', 1); await setClock(t.outletId, '2026-12-10T10:00:00+05:30');
    const cal = async () => (await t.owner.get('/compliance/calendar')).body, pest = async () => (await cal()).items.find((i: { code: string }) => i.code === 'pest_control');
    expect((await cal()).templateVersion).toBeTruthy(); expect((await cal()).items.length).toBeGreaterThanOrEqual(7);
    await t.owner.post('/documents', { type: 'pest_control', title: 'Visit', issuedOn: '2026-12-10' }); expect((await pest()).nextDueOn).toBe(addDaysISO('2026-12-10', 30));
    await t.owner.patch(`/obligations/${(await pest()).id}`, { frequencyDays: 15 }); await t.owner.post('/documents', { type: 'pest_control', title: 'Visit', issuedOn: '2026-12-10' }); expect((await pest()).nextDueOn).toBe('2026-12-25');
  });
  it('DASH-02, DASH-03, FB-03 ratings, complaints, stock, readiness and staff on shift reach the dashboard and menu report', async () => {
    const t = await tenant('Tiles House', 6), w = await t.staff('waiter', 'Wasim'); await setClock(t.outletId, '2026-12-10T12:00:00+05:30'); await w.client.post('/attendance/check-in');
    const [good, bad] = [(await addItem(t, 'Good Dosa', 90)).id, (await addItem(t, 'Bad Vada', 60)).id];
    for (const n of [1, 2, 3]) { const { bill, d } = await dineAndPay(t, w.client, n, [{ menuItemId: good, qty: 1 }, { menuItemId: bad, qty: 1 }]), f = await prisma.feedback.findUniqueOrThrow({ where: { billId: bill.id }, include: { ratings: true } }); await d.post(`/public/feedback/${f.token}`, { overall: 2, comment: 'Vada was stale and cold', items: f.ratings.map((r) => ({ id: r.id, rating: r.name === 'Good Dosa' ? 5 : 1 })) }); }
    const oil = (await t.owner.post('/ingredients', { name: 'Oil', unit: 'ml', reorderLevel: 500 })).body.id, milk = (await t.owner.post('/ingredients', { name: 'Milk', unit: 'ml' })).body.id; await t.owner.post('/inventory/stock-in', { ingredientId: milk, qty: 900, expiresOn: '2026-12-11' }); expect(oil).toBeTruthy();
    const d = (await t.owner.get('/dashboard')).body;
    expect(d.ratings).toMatchObject({ avg: 2, n: 3 }); expect(d.ratings.top[0]).toMatchObject({ name: 'Good Dosa', avg: 5 }); expect(d.ratings.bottom[0]).toMatchObject({ name: 'Bad Vada', avg: 1 }); expect(d.ratings.complaints).toHaveLength(3);
    expect(d.lowStock).toContain('Oil'); expect(d.expiring).toMatchObject([{ name: 'Milk', daysLeft: 1 }]); expect(d.readiness.score).toBeGreaterThanOrEqual(0); expect(d.staffOnShift).toBe(1);
    expect((await t.owner.get('/ai/menu-engineering')).body.items.find((i: { name: string }) => i.name === 'Bad Vada').rating).toBe(1);
  });
  it('CAM-08 table times: 45 minutes of dining and 10 minutes until clean', async () => {
    const t = await tenant('Times House', 2), w = await t.staff('waiter', 'Wasim'), tea = (await addItem(t, 'Tea', 20)).id; await setClock(t.outletId, '2026-12-10T12:00:00+05:30');
    const d = await dine(t, w.client, 1, [{ menuItemId: tea, qty: 1 }]); await advance(t.outletId, 45 * 60); const b = (await w.client.post(`/sessions/${d.sessionId}/bill`)).body; await w.client.post(`/bills/${b.id}/pay`, { method: 'cash' });
    await advance(t.outletId, 600); await w.client.post(`/tables/${t.tables[0].id}/state`, { state: 'vacant_clean' }); expect((await t.owner.get('/reports/table-times')).body.rows[0]).toEqual([1, 1, 45, 10]);
  });
  it('CAM-14 no cleaning seen after closing raises an event for review', async () => {
    const t = await tenant('Clean House', 1); await prisma.camera.create({ data: { outletId: t.outletId, name: 'Kitchen', role: 'kitchen', sourceType: 'file', sourceEnc: '', health: 'ok', detections: ['cleaning_activity'] } });
    await setClock(t.outletId, '2026-12-11T05:30:00+05:30'); await runDaily(await t.ctx()); expect(await prisma.visionEvent.findFirst({ where: { outletId: t.outletId } })).toMatchObject({ type: 'cleaning_missed', status: 'needs_review' });
  });
  it('STF-08, STF-09 certificate gaps show, and staff figures are orders served and time to accept', async () => {
    const t = await tenant('Figures House', 2), w = await t.staff('waiter', 'Wasim'); await t.staff('kitchen', 'Kiran'); await setClock(t.outletId, '2026-12-10T12:00:00+05:30'); await w.client.post('/attendance/check-in');
    const id = await order(await scan(t, 1), [{ menuItemId: (await addItem(t, 'Tea', 20)).id, qty: 1 }]); await advance(t.outletId, 20); await w.client.post(`/alerts/${(await prisma.alert.findFirstOrThrow({ where: { orderId: id } })).id}/ack`);
    const { ticketId } = (await w.client.post(`/orders/${id}/confirm`)).body; for (const s of ['PREPARING', 'READY']) await t.owner.post(`/tickets/${ticketId}/status`, { status: s }); await w.client.post(`/tickets/${ticketId}/status`, { status: 'SERVED' });
    const m = (await t.owner.get('/staff/metrics')).body.staff.find((s: { id: string }) => s.id === w.id); expect(m).toMatchObject({ daysPresent: 1, ordersServed: 1 }); expect(m.averageAckSec).toBeGreaterThanOrEqual(19); expect(m.averageAckSec).toBeLessThanOrEqual(23);
    expect((await t.owner.get('/compliance/readiness')).body.reasons.join()).toContain('1 of 1 food handlers have no valid medical certificate');
  });
});
