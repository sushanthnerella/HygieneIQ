import { beforeAll, describe, expect, it } from 'vitest';
import { purchasePlan } from '@/server/modules/forecast';
import { runReminders } from '@/server/modules/compliance';
import { runExpiryAlerts, stockLevels } from '@/server/modules/inventory';
import { runDaily } from '@/server/worker';
import { addDaysISO, addItem, client, order, PHOTO, prisma, scan, setClock, tenant, type Tenant, stillOpen } from './prd-helpers';

type S = Awaited<ReturnType<Tenant['staff']>>;

describe('INV stock and expiry', () => {
  let t: Tenant, w: S;
  beforeAll(async () => { t = await tenant('Stock House', 8); await setClock(t.outletId, '2026-12-10T12:00:00+05:30'); w = await t.staff('waiter', 'Wasim'); await t.staff('manager', 'Meena', { pin: '4321' }); });
  const ing = async (name: string, extra: object = {}) => (await t.owner.post('/ingredients', { name, unit: 'g', costPaise: 40, reorderLevel: 0, ...extra })).body.id as string;
  const stock = async (id: string) => (await stockLevels(await t.ctx())).find((x) => x.id === id)!.stock;

  it('INV-02 stock that is already expired is refused at the door', async () => {
    const id = await ing('Milk'); expect((await t.owner.post('/inventory/stock-in', { ingredientId: id, qty: 100, expiresOn: '2026-12-09' })).status).toBe(400);
    expect((await t.owner.post('/inventory/stock-in', { ingredientId: id, qty: 0, expiresOn: '2026-12-20' })).status).toBe(400);
  });
  it('INV-03 cancelling two dishes never puts back more stock than was taken', async () => {
    const p = await ing('Paneer'); await t.owner.post('/inventory/stock-in', { ingredientId: p, qty: 100, expiresOn: '2026-12-20' });
    const [a, b] = [await addItem(t, 'Paneer Tikka', 200), await addItem(t, 'Paneer Roll', 150)];
    for (const i of [a, b]) await t.owner.put(`/menu/items/${i.id}/recipe`, { lines: [{ ingredientId: p, qty: 150 }] });
    const id = await order(await scan(t, 1), [{ menuItemId: a.id, qty: 1 }, { menuItemId: b.id, qty: 1 }]); await w.client.post(`/orders/${id}/confirm`);
    expect(await stock(p)).toBe(0);
    for (const i of await prisma.orderItem.findMany({ where: { orderId: id } })) await t.owner.post(`/order-items/${i.id}/void`, { reason: 'Guest left' });
    expect(await stock(p), 'started with 100 g').toBe(100);
  });
  it('INV-03 changing the menu does not change what an order already on the table uses', async () => {
    const r = await ing('Rice'); await t.owner.post('/inventory/stock-in', { ingredientId: r, qty: 1000, expiresOn: '2027-12-20' });
    const i = await addItem(t, 'Biryani', 250, { variants: [{ name: 'Half', pricePaise: 15_000, recipeMult: 0.5 }, { name: 'Full', pricePaise: 25_000 }] });
    await t.owner.put(`/menu/items/${i.id}/recipe`, { lines: [{ ingredientId: r, qty: 200 }] });
    const id = await order(await scan(t, 2), [{ menuItemId: i.id, variantId: i.variants[0].id, qty: 1 }]);
    await t.owner.patch(`/menu/items/${i.id}`, { variants: [{ name: 'Half', pricePaise: 16_000, recipeMult: 0.5 }, { name: 'Full', pricePaise: 25_000 }] });
    await w.client.post(`/orders/${id}/confirm`);
    expect(await stock(r)).toBe(900);
  });
  it('INV-04 the alert window follows the restaurant’s setting', async () => {
    const c = await ing('Curd'); await t.owner.post('/inventory/stock-in', { ingredientId: c, qty: 500, batchNo: 'C5', expiresOn: '2026-12-15' });
    const texts = async () => { await prisma.message.deleteMany({ where: { outletId: t.outletId, type: 'expiry_alert' } }); await runExpiryAlerts(await t.ctx()); return (await prisma.message.findMany({ where: { outletId: t.outletId, type: 'expiry_alert' } })).map((m) => m.body).join(); };
    expect(await texts()).not.toContain('C5'); await t.owner.patch('/outlet/settings', { settings: { expiryAlertDays: 5 } }); expect(await texts()).toContain('C5');
  });
  it('INV-05 low stock is on the purchase list even with no sales history', async () => {
    const o = await ing('Oil', { reorderLevel: 2000 });
    expect((await purchasePlan(await t.ctx(), 3)).lines.find((l) => l.ingredientId === o)).toMatchObject({ buy: 2000 });
  });
  it('INV-06 waste needs one of the listed reasons', async () => {
    const x = await ing('Tomato'), b = (await t.owner.post('/inventory/stock-in', { ingredientId: x, qty: 100, expiresOn: '2026-12-20' })).body;
    expect((await t.owner.post('/inventory/waste', { batchId: b.id, qty: 10, reason: 'because' })).status).toBe(400);
    expect((await t.owner.post('/inventory/waste', { batchId: b.id, qty: 10, reason: 'spoiled' })).status).toBe(200); expect(await stock(x)).toBe(90);
  });
});

describe('STF attendance, leave, payroll', () => {
  let t: Tenant;
  const pay = async (staffId: string, month = '2026-11') => { const run = (await t.owner.post('/payroll', { month })).body; return run.payslips?.find((p: { staffId: string }) => p.staffId === staffId); };
  const leave = async (s: S, paid: boolean, from: string, to = from) => { const ty = (await t.owner.get('/leave')).body.types.find((x: { paid: boolean }) => x.paid === paid); const l = (await s.client.post('/leave', { leaveTypeId: ty.id, fromDay: from, toDay: to })).body; await t.owner.post(`/leave/${l.id}/decide`, { approve: true }); };
  const mark = (s: S, dayKey: string, status: string) => t.owner.put('/attendance', { staffId: s.id, dayKey, status });
  const monthly = { salaryType: 'monthly', salaryPaise: 3_000_000, joiningDate: '2025-01-01' }; // ₹30,000 a month, ₹1,000 a day in November
  beforeAll(async () => { t = await tenant('Pay House', 2); await setClock(t.outletId, '2026-12-05T10:00:00+05:30'); });

  it('STF-05 one day of unpaid leave that is also marked absent is deducted once', async () => {
    const s = await t.staff('waiter', 'Una', monthly); await leave(s, false, '2026-11-12'); await mark(s, '2026-11-12', 'absent');
    expect((await pay(s.id)).netPaise / 100).toBe(29_000);
  });
  it('STF-05 a day of approved paid leave that is also marked absent is still paid', async () => {
    const s = await t.staff('waiter', 'Pia', monthly); await leave(s, true, '2026-11-12'); await mark(s, '2026-11-12', 'absent');
    expect((await pay(s.id)).netPaise / 100).toBe(30_000);
  });
  it('STF-05 someone who left during the month is paid for the days they worked', async () => {
    const s = await t.staff('waiter', 'Leo', monthly); for (let d = 1; d <= 10; d++) await mark(s, `2026-11-${String(d).padStart(2, '0')}`, 'present');
    await t.owner.patch(`/staff/${s.id}`, { active: false, leftOn: '2026-11-10' });
    expect((await pay(s.id))?.netPaise, '10 of 30 days at ₹30,000').toBe(1_000_000);
    expect(await pay(s.id, '2026-12'), 'nothing for the month after').toBeUndefined();
  });
  it('STF-05 someone who came in on a day of unpaid leave is paid for it, and a daily worker is never paid twice for one day', async () => {
    const s = await t.staff('waiter', 'Kim', monthly); await leave(s, false, '2026-11-12', '2026-11-13'); await mark(s, '2026-11-13', 'present'); expect((await pay(s.id)).netPaise / 100).toBe(29_000);
    const d = await t.staff('waiter', 'Dan', { salaryType: 'daily', salaryPaise: 80_000, joiningDate: '2025-01-01' }); await leave(d, true, '2026-11-12'); await mark(d, '2026-11-12', 'present'); await mark(d, '2026-11-13', 'present'); expect((await pay(d.id)).netPaise / 100).toBe(1_600);
  });
  it('STF-05 the manager can enter hours, and days with no times are counted as 8 hours and flagged', async () => {
    const s = await t.staff('waiter', 'Hema', { salaryType: 'hourly', salaryPaise: 10_000, joiningDate: '2025-01-01' }); await mark(s, '2026-11-10', 'present'); await mark(s, '2026-11-11', 'half');
    await t.owner.put('/attendance', { staffId: s.id, dayKey: '2026-11-12', status: 'present', workedMin: 330 }); await mark(s, '2026-11-13', 'absent');
    const p = await pay(s.id); expect(p.netPaise / 100).toBe((8 + 4 + 5.5) * 100); expect(p.breakdown.assumedHoursDays).toBe(2);
  });
  it('STF-05 hourly staff the manager marked present are paid', async () => {
    const s = await t.staff('waiter', 'Hari', { salaryType: 'hourly', salaryPaise: 10_000, joiningDate: '2025-01-01' }); await mark(s, '2026-11-10', 'present'); await mark(s, '2026-11-11', 'present');
    expect((await pay(s.id)).netPaise).toBeGreaterThan(0);
  });
  it('STF-05 payroll cannot be made final before the month is over', async () => {
    const s = await t.staff('waiter', 'Mia', monthly), run = (await t.owner.post('/payroll', { month: '2026-12' })).body; // today is 5 December
    expect(run.payslips.some((p: { staffId: string }) => p.staffId === s.id)).toBe(true); expect((await t.owner.post(`/payroll/${run.id}/finalise`)).status).toBe(409);
  });
  it('STF-05 a half day costs half a day, and overtime is paid by the hour', async () => {
    const s = await t.staff('waiter', 'Hal', { ...monthly, salaryPaise: 2_400_000 }); await mark(s, '2026-11-03', 'half'); await t.owner.put('/attendance', { staffId: s.id, dayKey: '2026-11-04', status: 'present', overtimeMin: 120 });
    expect((await pay(s.id)).netPaise / 100).toBe(24_000 - 400 + 200);
  });
  it('STF-05 PF, ESI and PT stay off until switched on, then show on the slip as placeholders', async () => {
    const s = await t.staff('waiter', 'Stu', monthly); expect((await pay(s.id)).breakdown.deductions).toEqual([]);
    await t.owner.patch('/outlet/settings', { settings: { payroll: { overtimeMultiplier: 1, pf: { enabled: true, bp: 1200 }, esi: { enabled: false, bp: 75 }, pt: { enabled: true, paise: 20_000 } } } });
    const p = await pay(s.id); await t.owner.patch('/outlet/settings', { settings: { payroll: { overtimeMultiplier: 1, pf: { enabled: false, bp: 1200 }, esi: { enabled: false, bp: 75 }, pt: { enabled: false, paise: 20_000 } } } });
    expect(p.breakdown.deductions).toEqual([{ label: 'PF', paise: 360_000 }, { label: 'Professional tax', paise: 20_000 }]); expect(p.netPaise).toBe(2_620_000);
  });
  it('STF-03 someone who finishes after midnight can check out, and the hours count', async () => {
    const x = await tenant('Late Pay', 1), s = await x.staff('waiter', 'Nia', { salaryType: 'hourly', salaryPaise: 10_000 });
    await setClock(x.outletId, '2026-12-04T18:00:00+05:30'); await s.client.post('/attendance/check-in');
    await setClock(x.outletId, '2026-12-05T00:30:00+05:30'); const r = await s.client.post('/attendance/check-out');
    expect(r.status, r.body.error).toBe(200);
  });
  it('STF-03 Wi-Fi-only check-in cannot be passed from outside with a forged header', async () => {
    const x = await tenant('Wifi House', 1), s = await x.staff('waiter', 'Raj'); await x.owner.patch('/outlet/settings', { settings: { attendanceLanOnly: true } });
    // What a proxy sends for someone outside who adds their own X-Forwarded-For: their text first, their real address last.
    const away = client({ 'x-forwarded-for': '192.168.1.5, 49.37.1.2' }); await away.post('/auth/otp/request', { phone: s.phone }); await away.post('/auth/otp/verify', { phone: s.phone, code: '123456' });
    expect((await away.post('/attendance/check-in')).status).toBe(403);
  });
  it('STF-04 leave beyond the balance is refused and a rejected request leaves the balance alone', async () => {
    const s = await t.staff('waiter', 'Bob', monthly), ty = (await t.owner.get('/leave')).body.types.find((x: { paid: boolean }) => x.paid);
    const l = (await s.client.post('/leave', { leaveTypeId: ty.id, fromDay: '2026-12-10', toDay: '2026-12-25' })).body;
    expect((await t.owner.post(`/leave/${l.id}/decide`, { approve: true })).status).toBe(409); await t.owner.post(`/leave/${l.id}/decide`, { approve: false });
    expect((await s.client.get('/me/staff')).body.balances.find((b: { id: string }) => b.id === ty.id).used).toBe(0);
  });
  it('STF-02 a night shift can run past midnight', async () => { expect((await t.owner.post('/shifts', { name: 'Night', startMin: 18 * 60, endMin: 25 * 60 })).status).toBe(200); });
});

describe('CMP food safety', () => {
  let t: Tenant;
  const run = async (name: string, over: object = {}, x = t) => {
    const l = (await x.owner.get('/checklists')).body.checklists.find((c: { name: string }) => c.name === name);
    const answers = Object.fromEntries(l.items.map((i: { key: string; type: string; min?: number }) => [i.key, i.type === 'temp' ? { value: i.min === 0 ? 4 : -18 } : { ok: true, photo: PHOTO }]));
    return x.owner.post(`/checklists/${l.id}/run`, { answers: { ...answers, ...over } });
  };
  beforeAll(async () => { t = await tenant('Safe House', 2); await setClock(t.outletId, '2026-12-10T08:30:00+05:30'); });

  it('CMP-01 one reminder at each of 60, 30, 15, 7 and 1 days, then one when it expires', async () => {
    await t.owner.post('/documents', { type: 'fssai_licence', title: 'Licence', number: '12345678901234', expiresOn: addDaysISO('2026-12-10', 61) });
    const on: number[] = [];
    for (let left = 61; left >= -3; left--) {
      await setClock(t.outletId, `${addDaysISO('2026-12-10', 61 - left)}T09:00:00+05:30`);
      const n = await prisma.message.count({ where: { outletId: t.outletId, type: 'compliance_reminder' } }); await runReminders(await t.ctx());
      if ((await prisma.message.count({ where: { outletId: t.outletId, type: 'compliance_reminder' } })) > n) on.push(left);
    }
    await setClock(t.outletId, '2026-12-10T08:30:00+05:30');
    expect(on).toEqual([60, 30, 15, 7, 1, -1]);
  });
  it('CMP-03 a checklist on time is not late, and a fridge at 9 °C opens a task', async () => {
    const r = await run('Opening checks', { fridge: { value: 9 } }); expect(r.body).toMatchObject({ late: false, failed: 1 });
    expect(await prisma.task.findFirst({ where: { outletId: t.outletId, sourceId: r.body.id } })).toMatchObject({ severity: 'high', status: 'open' });
  });
  stillOpen('CMP-03 closing checks cannot be ticked off in the morning', async () => {
    const r = await run('Closing checks'); // 08:30, due 22:45
    expect(r.status >= 400 || r.body.early === true, `accepted at 08:30 as ${r.body.late ? 'late' : 'on time'}`).toBe(true);
  });
  it('CMP-03 closing checks done just after midnight count for the night before, as late', async () => {
    const x = await tenant('Midnight House', 1); await setClock(x.outletId, '2026-12-11T00:20:00+05:30');
    const r = await run('Closing checks', {}, x), row = await prisma.checklistRun.findUniqueOrThrow({ where: { id: r.body.id } });
    expect({ day: row.dayKey, late: row.late }).toEqual({ day: '2026-12-10', late: true });
  });
  stillOpen('CMP-03 (v1.0 FR-143) a missed checklist sends a nudge', async () => {
    const x = await tenant('Forgot House', 1); await x.staff('manager', 'Meena'); await setClock(x.outletId, '2026-12-10T23:59:00+05:30'); await runDaily(await x.ctx());
    const [m, a] = [await prisma.message.findMany({ where: { outletId: x.outletId } }), await prisma.alert.findMany({ where: { outletId: x.outletId } })];
    expect([...m.map((z) => z.body), ...a.map((z) => z.title)].some((z) => /check(list|s)/i.test(z))).toBe(true);
  });
  it('CMP-04 a task cannot be closed without saying what was done', async () => {
    const id = (await prisma.task.findFirstOrThrow({ where: { outletId: t.outletId } })).id;
    expect((await t.owner.patch(`/tasks/${id}`, { status: 'done' })).status).toBe(400); expect((await t.owner.patch(`/tasks/${id}`, { status: 'done', resolution: 'Serviced' })).status).toBe(200);
  });
  it('CMP-06 the score adds up and every lost point has a reason', async () => {
    const r = (await t.owner.get('/compliance/readiness')).body as { score: number; parts: { points: number; max: number }[]; reasons: string[] };
    expect(r.parts.reduce((s, p) => s + p.max, 0)).toBe(100); expect(r.parts.reduce((s, p) => s + p.points, 0)).toBe(r.score); if (r.score < 100) expect(r.reasons.length).toBeGreaterThan(0);
  });
  it('CMP-07 the inspection report is a PDF made well inside 30 seconds', async () => {
    const at = Date.now(), r = await t.owner.get('/compliance/inspection.pdf'); expect(r.body.subarray(0, 5).toString()).toBe('%PDF-'); expect(Date.now() - at).toBeLessThan(30_000);
  });
});
