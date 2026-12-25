import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays } from '@/lib/time';
import { addItem, anon, client, dine, phone, prisma, tenant, type Client, type Diner, type Tenant } from '../helpers';

/** The same server without the demo switched on: what a real restaurant gets. */
let t: Tenant, w: Client, dal: string;
beforeAll(async () => { t = await tenant('Real Kitchen', 6); w = (await t.staff('waiter', 'Ravi')).client; await w.post('/attendance/check-in'); dal = (await addItem(t, 'Dal', 100)).id; });
afterEach(() => vi.unstubAllEnvs());
const live = () => vi.stubEnv('NODE_ENV', 'production');
const billed = async (n: number): Promise<{ d: Diner; id: string }> => { const d = await dine(t, w, n, [{ menuItemId: dal, qty: 1 }]); return { d, id: (await w.post(`/sessions/${d.sessionId}/bill`)).body.id }; };

describe('PLT-02 signing in without an SMS provider', () => {
  it('a code from the manager works after the staff member asks for one on the login page', async () => {
    const s = await t.staff('waiter', 'Sita'); live();
    const { code } = (await t.owner.post(`/staff/${s.id}/login-code`)).body; expect(code).not.toBe('123456');
    const c = client(); expect((await c.post('/auth/otp/request', { phone: s.phone })).body).toMatchObject({ texted: false }); // the page always asks first
    expect((await c.post('/auth/otp/verify', { phone: s.phone, code })).status).toBe(200);
  });
  it('sign-up asks for an email and password, because the new owner could never receive a code', async () => {
    live(); const ph = phone(); expect((await anon.post('/auth/signup', { restaurantName: 'X', ownerName: 'Y', phone: ph })).status).toBe(400);
    expect(await prisma.user.count({ where: { phone: ph } })).toBe(0);
  });
});
describe('BILL-04 UPI without a payment gateway', () => {
  it('a guest cannot mark their own bill as paid', async () => {
    const { d, id } = await billed(1); await t.owner.patch('/outlet/settings', { upiVpa: 'realkitchen@okhdfc' }); live();
    const p = (await d.post('/c/bill/pay')).body; expect((await anon.post(`/public/pay/${p.token}`, { result: 'success' })).status).toBe(403);
    expect(await prisma.bill.findUnique({ where: { id } })).toMatchObject({ status: 'ISSUED' });
  });
  it('the guest pays the restaurant’s own UPI ID, and the waiter confirms the money arrived', async () => {
    const { d, id } = await billed(2); await t.owner.patch('/outlet/settings', { upiVpa: 'realkitchen@okhdfc' }); live();
    const p = (await d.post('/c/bill/pay')).body, page = (await anon.get(`/public/pay/${p.token}`)).body;
    expect(page).toMatchObject({ provider: 'direct', status: 'PENDING' }); expect(decodeURIComponent(page.upiLink)).toContain('pa=realkitchen@okhdfc');
    expect((await w.post(`/bills/${id}/pay`, { method: 'upi' })).status).toBe(200); expect((await anon.get(`/public/pay/${p.token}`)).body.status).toBe('SUCCESS');
  });
  it('with no UPI ID there is no UPI payment, and money can never go to a made-up address', async () => {
    const { d } = await billed(3); await t.owner.patch('/outlet/settings', { upiVpa: '' }); live();
    expect((await d.post('/c/bill/pay')).status).toBe(409); expect((await d.get('/c/bill')).body.canPayOnline).toBe(false);
  });
});
describe('BILL-04 pressing twice', () => {
  it('two taps on Cash, or two waiters at once, record one payment', async () => {
    const { id } = await billed(5), codes = (await Promise.all([w, w, t.owner].map((c) => c.post(`/bills/${id}/pay`, { method: 'cash' })))).map((r) => r.status);
    expect(await prisma.payment.count({ where: { billId: id, status: 'SUCCESS' } })).toBe(1); expect(codes.sort()).toEqual([200, 409, 409]);
    expect(await prisma.alert.count({ where: { outletId: t.outletId, kind: 'payment_problem' } })).toBe(0);
  });
});
describe('MSG-01 WhatsApp not connected', () => {
  it('guests are not promised a bill on WhatsApp, and nothing is recorded as sent', async () => {
    const { d, id } = await billed(4); await d.post('/c/customer', { phone: '9812345678' }); live();
    expect((await d.get('/c/state')).body.whatsapp).toBe(false); expect((await d.post('/c/bill/whatsapp', { phone: '9812345678' })).status).toBe(409);
    await w.post(`/bills/${id}/pay`, { method: 'cash' }); const { dispatchDue } = await import('@/server/messaging'); await dispatchDue();
    expect((await prisma.message.findMany({ where: { outletId: t.outletId, channel: 'whatsapp', recipient: '+919812345678', type: 'feedback_request' } })).map((m) => m.status)).toEqual(['not_connected']);
  });
});
describe('Running unattended', () => {
  it('CMP-01: licence reminders also appear inside the app, so they are seen without WhatsApp', async () => {
    const { runReminders } = await import('@/server/modules/compliance'); const c = await t.ctx();
    await t.owner.post('/documents', { type: 'fssai_licence', title: 'Licence', expiresOn: addDays(c.today(), 14) }); live(); await runReminders(await t.ctx());
    expect(await prisma.alert.findFirst({ where: { outletId: t.outletId, kind: 'compliance_due' } })).toMatchObject({ targetRole: 'manager', title: 'FSSAI licence expires in 14 days' });
  });
  it('a hosted server backs itself up once a night, not once per restaurant', async () => {
    const { nightlyBackup } = await import('@/server/worker'), dir = path.join(process.env.DATA_DIR!, 'backups'), count = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.tar.gz')).length : 0; live();
    await nightlyBackup(new Date('2026-12-10T19:00:00Z')); expect(count(), '00:30 in India is too early').toBe(0);
    await nightlyBackup(new Date('2026-12-10T21:00:00Z')); await nightlyBackup(new Date('2026-12-10T21:01:00Z')); expect(count()).toBe(1);
  });
});
