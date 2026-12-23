import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { anon, addItem, client, login, prisma, tenant, type Tenant } from '../helpers';

let a: Tenant, b: Tenant;
beforeAll(async () => { a = await tenant('Tenant A'); b = await tenant('Tenant B'); });
afterEach(() => { process.env.DEPLOYMENT_MODE = 'cloud'; delete process.env.LAN_URL; });

describe('TC-PLT-01 cross-tenant isolation', () => {
  it('cannot read or change another tenant\'s menu, tables, staff or files', async () => {
    const item = await addItem(b, 'Secret Curry', 300);
    const w = await b.staff('waiter');
    const photo = await b.owner.post(`/menu/items/${item.id}/photo`, { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' });
    expect(photo.status).toBe(200);
    for (const r of [
      await a.owner.patch(`/menu/items/${item.id}`, { pricePaise: 1 }),
      await a.owner.patch(`/staff/${w.id}`, { name: 'Hacked' }),
      await a.owner.get(`/files/${photo.body.fileId}`),
      await a.owner.post(`/tables/${b.tables[0].id}/rotate-qr`),
      await a.owner.post('/menu/items', { categoryId: (await b.owner.get('/menu')).body.categories[0].id, name: 'X', pricePaise: 100 }),
    ]) expect([403, 404]).toContain(r.status);
    expect(JSON.stringify((await a.owner.get('/menu')).body)).not.toContain('Secret Curry');
    expect((await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })).pricePaise).toBe(30000);
  });
  it('cannot switch into an outlet without a membership', async () => {
    expect((await a.owner.post('/me/outlet', { outletId: b.outletId })).status).toBe(403);
  });
});

describe('TC-PLT-02 OTP login and roles', () => {
  it('enforces roles on the server', async () => {
    const [waiter, kitchen, cashier, manager] = await Promise.all([a.staff('waiter'), a.staff('kitchen'), a.staff('cashier'), a.staff('manager')]);
    const status = async (c: typeof waiter, p: string) => (await c.client.get(p)).status;
    expect(await status(waiter, '/outlet/settings')).toBe(403);
    expect(await status(waiter, '/staff')).toBe(403);
    expect(await status(kitchen, '/menu')).toBe(403);
    expect(await status(kitchen, '/audit')).toBe(403);
    expect(await status(cashier, '/outlet/settings')).toBe(403);
    expect(await status(manager, '/outlet/settings')).toBe(200);
    expect((await a.owner.get('/outlet/settings')).status).toBe(200);
    expect((await a.owner.get('/me')).body.role).toBe('owner');
  });
  it('rejects a wrong code and locks the challenge after five tries', async () => {
    const c = client();
    await c.post('/auth/otp/request', { phone: a.ownerPhone });
    for (let i = 0; i < 5; i++) expect((await c.post('/auth/otp/verify', { phone: a.ownerPhone, code: '000000' })).status).toBe(400);
    expect((await c.post('/auth/otp/verify', { phone: a.ownerPhone, code: '123456' })).status).toBe(400);
  });
  it('does not reveal whether a phone number has an account', async () => {
    const known = await anon.post('/auth/otp/request', { phone: a.ownerPhone });
    const unknown = await anon.post('/auth/otp/request', { phone: '+919000000001' });
    expect(unknown.body).toEqual(known.body);
  });
  it('requires login, and blocks requests without the anti-CSRF header', async () => {
    expect((await anon.get('/menu')).status).toBe(401);
    expect((await client({ 'x-hiq': '' }).post('/auth/logout')).status).toBe(403);
  });
  it('removes access as soon as a staff member is deactivated', async () => {
    const w = await a.staff('waiter', 'Leaver');
    expect((await w.client.get('/me')).body.role).toBe('waiter');
    await a.owner.patch(`/staff/${w.id}`, { active: false });
    expect((await w.client.get('/tables')).status).toBe(403);
  });
  it('signs in an owner by email and password', async () => {
    await a.owner.patch('/me', { email: 'asha@example.com', password: 'correct horse' });
    expect((await client().post('/auth/login', { email: 'asha@example.com', password: 'nope nope' })).status).toBe(400);
    const c = client();
    expect((await c.post('/auth/login', { email: 'ASHA@example.com', password: 'correct horse' })).status).toBe(200);
    expect((await c.get('/me')).body.role).toBe('owner');
  });
  it('lets a manager issue a login code for staff when no SMS provider is available', async () => {
    const w = await a.staff('waiter', 'Offline');
    const code = (await a.owner.post(`/staff/${w.id}/login-code`)).body.code;
    expect(code).toMatch(/^\d{6}$/);
    expect((await client().post('/auth/otp/verify', { phone: w.phone, code })).status).toBe(200);
  });
});

describe('TC-PLT-03 outlet setup and signed QR codes', () => {
  it('creates 12 unique signed table links and a printable PDF', async () => {
    expect(a.tables).toHaveLength(12);
    expect(new Set(a.tables.map((t) => t.qrToken)).size).toBe(12);
    const pdf = await a.owner.get('/tables/qr.pdf');
    expect(pdf.res.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.body.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it('rejects a tampered link', async () => {
    const tok = a.tables[6].qrToken;
    expect((await anon.get(`/public/menu/${tok}`)).body.table.number).toBe(7);
    const swapped = tok.replace(a.tables[6].id, a.tables[7].id);
    for (const bad of [swapped, `${tok.slice(0, -1)}${tok.endsWith('A') ? 'B' : 'A'}`, 'junk']) {
      const r = await anon.get(`/public/menu/${bad}`);
      expect(r.status).toBe(400);
      expect(r.body.error).toBe('Invalid table link');
    }
  });
  it('rotating a QR code invalidates the old print', async () => {
    const t = (await a.owner.get('/tables')).body.tables[11];
    await a.owner.post(`/tables/${t.id}/rotate-qr`);
    expect((await anon.get(`/public/menu/${t.qrToken}`)).status).toBe(400);
  });
  it('validates GSTIN and FSSAI formats', async () => {
    expect((await a.owner.patch('/outlet/settings', { gstin: 'BAD' })).status).toBe(400);
    expect((await a.owner.patch('/outlet/settings', { fssaiNo: '123' })).status).toBe(400);
  });
});

describe('TC-PLT-04 audit log', () => {
  it('records price and role changes with before and after', async () => {
    const item = await addItem(a, 'Audit Dosa', 100);
    await a.owner.patch(`/menu/items/${item.id}`, { pricePaise: 12000 });
    const s = await a.staff('waiter', 'Promoted');
    await a.owner.patch(`/staff/${s.id}`, { role: 'manager' });
    const { entries } = (await a.owner.get('/audit')).body;
    expect(entries.find((e: { action: string }) => e.action === 'menu.price_change')).toMatchObject({ before: { pricePaise: 10000 }, after: { pricePaise: 12000 }, actorName: 'Asha (owner)' });
    const role = entries.find((e: { action: string }) => e.action === 'staff.role_change');
    expect(role).toMatchObject({ before: { role: 'waiter' }, after: { role: 'manager' } });
    expect(Math.abs(Date.parse(role.createdAt) - Date.now())).toBeLessThan(60_000);
  });
  it('is append-only, even for direct database writes', async () => {
    const e = await prisma.auditLog.findFirstOrThrow();
    await expect(prisma.auditLog.delete({ where: { id: e.id } })).rejects.toThrow();
    await expect(prisma.auditLog.update({ where: { id: e.id }, data: { action: 'x' } })).rejects.toThrow();
    expect((await a.owner.del(`/audit/${e.id}`)).status).toBe(404);
  });
});

describe('TC-PLT-05 deployment mode', () => {
  it('on-prem mode disables signup and prints LAN links', async () => {
    process.env.DEPLOYMENT_MODE = 'onprem';
    process.env.LAN_URL = 'http://192.168.1.10:3000';
    const r = await anon.post('/auth/signup', { restaurantName: 'New', ownerName: 'N', phone: '+919111111111', sampleData: false });
    expect(r.status).toBe(403);
    expect((await a.owner.get('/tables')).body.tables[0].qrUrl).toMatch(/^http:\/\/192\.168\.1\.10:3000\/t\//);
  });
  it('cloud mode uses the public URL', async () => {
    expect((await a.owner.get('/tables')).body.tables[0].qrUrl).toMatch(/^http:\/\/localhost:3000\/t\//);
  });
});

describe('PLT-08 feature flags', () => {
  it('a disabled module is blocked on the server', async () => {
    const t = await tenant('Flags', 2);
    const admin = await prisma.user.create({ data: { name: 'Root', phone: '+919222222222', isPlatformAdmin: true } });
    const c = await login(admin.phone!);
    expect((await t.owner.patch(`/platform/outlets/${t.outletId}/features`, { staff: false })).status).toBe(403);
    expect((await c.patch(`/platform/outlets/${t.outletId}/features`, { staff: false })).status).toBe(200);
    expect((await t.owner.get('/staff')).status).toBe(403);
  });
});
