import { beforeAll, describe, expect, it } from 'vitest';
import { saveFile } from '@/server/files';
import { prisma, tenant, type Tenant } from '../helpers';

let t: Tenant;
beforeAll(async () => { t = await tenant('Private House', 1); });
describe('PRD section 13 privacy', () => {
  it('a consultant can read food-safety papers but not payslips', async () => {
    const c = await t.staff('consultant');
    const pdf = Buffer.from('%PDF-1.4 test');
    const slip = await saveFile(await t.ctx(), 'payslip', pdf, { sensitive: true }), doc = await saveFile(await t.ctx(), 'compliance_doc', pdf, { sensitive: true });
    expect((await c.client.get(`/files/${slip.id}`)).status).toBe(403);
    expect((await c.client.get(`/files/${doc.id}`)).status).toBe(200);
    expect((await t.owner.get(`/files/${slip.id}`)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { outletId: t.outletId, action: 'file.view' } })).toBe(2);
  });
  it('a guest can be forgotten: phone, name and message texts go, the bills stay', async () => {
    const phone = '+919811112222';
    const cu = await prisma.customer.create({ data: { outletId: t.outletId, phone, name: 'Kavya', birthday: '01-02', consentMarketing: true, consentTransactional: true, visits: 3 } });
    await prisma.message.create({ data: { outletId: t.outletId, channel: 'whatsapp', type: 'bill', recipient: phone, recipientName: 'Kavya', body: 'Hello Kavya', payload: { vars: { name: 'Kavya' } }, createdAt: new Date() } });
    const w = await t.staff('waiter');
    expect((await w.client.post('/customers/forget', { phone })).status).toBe(403);
    expect((await t.owner.post('/customers/forget', { phone: '9811112222' })).status).toBe(200);
    const row = await prisma.customer.findUniqueOrThrow({ where: { id: cu.id } });
    expect(row).toMatchObject({ name: '', birthday: '', consentMarketing: false, consentTransactional: false, visits: 3 });
    const all = JSON.stringify([row, await prisma.message.findMany({ where: { outletId: t.outletId } }), await prisma.auditLog.findMany({ where: { outletId: t.outletId, action: 'customer.forget' } })]);
    expect(all).not.toContain('9811112222');
    expect(all).not.toContain('Kavya');
    expect((await t.owner.post('/customers/forget', { phone })).status).toBe(404);
  });
  it('prints a CCTV notice for the wall', async () => {
    expect((await t.owner.get('/cameras/notice.pdf')).body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
