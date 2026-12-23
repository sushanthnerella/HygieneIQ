import { Prisma } from '@prisma/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { addItem, dineAndPay, order, prisma, scan, setClock, tenant, type Tenant } from '../helpers';

type S = Awaited<ReturnType<Tenant['staff']>>;
let t: Tenant, a: S, d: S;
beforeAll(async () => {
  t = await tenant('People House', 6);
  await setClock(t.outletId, '2026-11-30T18:00:00+05:30');
  a = await t.staff('waiter', 'Anil', { salaryType: 'monthly', salaryPaise: 1_800_000, joiningDate: '2025-01-01', bankDetails: 'HDFC 5012345678' });
  d = await t.staff('waiter', 'Dev');
});

describe('TC-STF-01 check-in drives routing', () => {
  it('assigns only waiters who are checked in', async () => {
    const shift = (await t.owner.post('/shifts', { name: 'Evening', startMin: 960, endMin: 1380 })).body;
    await t.owner.put('/shifts/roster', { dayKey: '2026-11-30', entries: [{ staffId: a.id, shiftId: shift.id }, { staffId: d.id, shiftId: shift.id }] });
    await a.client.post('/attendance/check-in');
    const x = (await addItem(t, 'Tea', 20)).id;
    for (const n of [1, 2, 3]) await order(await scan(t, n), [{ menuItemId: x, qty: 1 }]);
    const alerts = await prisma.alert.findMany({ where: { outletId: t.outletId, kind: 'new_order' } });
    expect(alerts.every((z) => z.targetStaffId === a.id)).toBe(true);
    await dineAndPay(t, a.client, 4, [{ menuItemId: x, qty: 1 }]);
  });
  it('STF-03: LAN-only check-in refuses outside addresses', async () => {
    const { client } = await import('../helpers');
    await t.owner.patch('/outlet/settings', { settings: { attendanceLanOnly: true } });
    const away = client({ 'x-forwarded-for': '49.37.1.2' });
    await away.post('/auth/otp/request', { phone: d.phone });
    await away.post('/auth/otp/verify', { phone: d.phone, code: '123456' });
    expect((await away.post('/attendance/check-in')).status).toBe(403);
    await t.owner.patch('/outlet/settings', { settings: { attendanceLanOnly: false } });
  });
});

describe('TC-STF-02 leave and payroll', () => {
  it('pays 28 of 30 days plus overtime less the advance, with a payslip sent to WhatsApp', async () => {
    const types = (await t.owner.get('/leave')).body.types as { id: string; name: string; paid: boolean }[];
    const paid = types.find((x) => x.paid)!, unpaid = types.find((x) => !x.paid)!;
    const ask = async (leaveTypeId: string, fromDay: string, toDay: string) => (await a.client.post('/leave', { leaveTypeId, fromDay, toDay, reason: 'Family' })).body.id;
    const [l1, l2, l3] = [await ask(paid.id, '2026-11-10', '2026-11-11'), await ask(unpaid.id, '2026-11-20', '2026-11-21'), await ask(paid.id, '2026-11-25', '2026-11-25')];
    expect((await a.client.post(`/leave/${l1}/decide`, { approve: true })).status).toBe(403);
    await t.owner.post(`/leave/${l1}/decide`, { approve: true });
    await t.owner.post(`/leave/${l2}/decide`, { approve: true });
    await t.owner.post(`/leave/${l3}/decide`, { approve: false });
    for (let i = 1; i <= 30; i++) if (![10, 11, 20, 21, 30].includes(i)) await t.owner.put('/attendance', { staffId: a.id, dayKey: `2026-11-${String(i).padStart(2, '0')}`, status: 'present', overtimeMin: i === 1 ? 400 : 0 });
    await t.owner.post('/advances', { staffId: a.id, amountPaise: 100_000, note: 'Festival' });
    const run = (await t.owner.post('/payroll', { month: '2026-11' })).body;
    const slip = run.payslips.find((p: { staffId: string }) => p.staffId === a.id);
    expect(slip.netPaise).toBe(1_630_000);
    expect(slip.breakdown).toMatchObject({ payableDays: 28, presentDays: 26, paidLeaveDays: 2, unpaidLeaveDays: 2, deductions: [] });
    expect((await t.owner.post(`/payroll/${run.id}/finalise`)).status).toBe(200);
    expect((await t.owner.post(`/payroll/${run.id}/finalise`)).status).toBe(409);
    const m = await prisma.message.findFirstOrThrow({ where: { outletId: t.outletId, type: 'payslip', recipient: a.phone } });
    expect(m.body).toContain('₹16,300');
    const mine = (await a.client.get('/me/staff')).body;
    expect(mine.payslips).toHaveLength(1);
    expect(mine.balances.find((b: { name: string }) => b.name === paid.name)).toMatchObject({ used: 2 });
    expect((await a.client.get(`/payslips/${slip.id}.pdf`)).body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await d.client.get(`/payslips/${slip.id}.pdf`)).status).toBe(404);
    // The advance was used up, so December starts clean.
    expect((await prisma.advance.findFirstOrThrow({ where: { staffId: a.id } })).payrollRunId).toBe(run.id);
  });
  it('bank details are stored encrypted and never returned', async () => {
    const row = await prisma.staff.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.bankEnc).not.toContain('5012345678');
    expect(JSON.stringify((await t.owner.get('/staff')).body)).not.toContain('bankEnc');
  });
  it('refuses leave that ends before it starts or overlaps', async () => {
    const id = (await t.owner.get('/leave')).body.types[0].id;
    expect((await a.client.post('/leave', { leaveTypeId: id, fromDay: '2026-12-05', toDay: '2026-12-01' })).status).toBe(400);
    expect((await a.client.post('/leave', { leaveTypeId: id, fromDay: '2026-11-11', toDay: '2026-11-12' })).status).toBe(409);
  });
});

describe('TC-STF-03 no staff scoring from cameras', () => {
  it('no camera table can point at a staff member, and staff reports are operational only', async () => {
    const camera = Prisma.dmmf.datamodel.models.filter((m) => ['Camera', 'CameraZone', 'CameraHealthIncident', 'VisionEvent'].includes(m.name));
    expect(camera).toHaveLength(4);
    for (const m of camera) expect(m.fields.map((f) => f.name).filter((n) => /staff|user|person|face/i.test(n))).toEqual([]);
    const { staff } = (await t.owner.get('/staff/metrics?from=2026-11-01&to=2026-11-30')).body;
    const row = staff.find((s: { id: string }) => s.id === a.id);
    expect(Object.keys(row).sort()).toEqual(['averageAckSec', 'daysPresent', 'id', 'name', 'ordersServed', 'role']);
    expect(row.ordersServed).toBe(1);
  });
});
