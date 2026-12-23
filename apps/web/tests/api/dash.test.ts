import { beforeAll, describe, expect, it } from 'vitest';
import { addItem, dineAndPay, prisma, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client;
beforeAll(async () => {
  t = await tenant('Dash House', 6);
  w = (await t.staff('waiter', '=cmd|calc')).client;
  await w.post('/attendance/check-in');
  const x = (await addItem(t, 'Meal', 100)).id;
  await dineAndPay(t, w, 1, [{ menuItemId: x, qty: 2 }]);
  await dineAndPay(t, w, 2, [{ menuItemId: x, qty: 1 }], 'card');
});
describe('DASH-01 to DASH-05', () => {
  it('today\'s numbers match the ledger', async () => {
    const d = (await t.owner.get('/dashboard')).body;
    const total = (await prisma.bill.aggregate({ where: { outletId: t.outletId, status: 'PAID' }, _sum: { totalPaise: true } }))._sum.totalPaise!;
    expect(d.today).toMatchObject({ salesPaise: total, bills: 2, orders: 2, averageBillPaise: Math.round(total / 2) });
    expect(d.tables).toMatchObject({ vacated_needs_cleaning: 2, vacant_clean: 4 });
    expect(d.staffOnShift).toBe(1);
  });
  it.each(['sales-by-day', 'sales-by-item', 'sales-by-category', 'sales-by-payment', 'attendance', 'payroll', 'wastage', 'feedback', 'table-times'])('%s exports as JSON, CSV and PDF', async (name) => {
    expect((await t.owner.get(`/reports/${name}`)).status).toBe(200);
    expect((await t.owner.get(`/reports/${name}.csv`)).res.headers.get('content-type')).toContain('text/csv');
    expect((await t.owner.get(`/reports/${name}.pdf`)).body.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('reports add up, reject unknown names, and defuse spreadsheet formulas', async () => {
    const item = (await t.owner.get('/reports/sales-by-item')).body;
    expect(item.rows[0]).toEqual(['Meal', 'Mains', 3, 30000]);
    expect((await t.owner.get('/reports/nope')).status).toBe(404);
    expect((await w.get('/reports/payroll')).status).toBe(403);
    expect((await t.owner.get('/reports/attendance.csv')).body.toString()).toContain("'=cmd|calc");
  });
});
