import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { addItem, anon, client, dine, phone, prisma, tenant } from '../helpers';

/** TC-PORT-03: a real hosted server with no SMS and no help from us. */
const live = () => vi.stubEnv('NODE_ENV', 'production');
const mail = () => `owner-${randomUUID().slice(0, 8)}@example.in`;
const form = (x: object = {}) => ({ restaurantName: 'Annapurna', ownerName: 'Lata', phone: phone(), email: mail(), password: 'a long password', ...x });
afterEach(() => vi.unstubAllEnvs());

describe('TC-PORT-03 an owner starts alone', () => {
  it('signs up, sets up tables, menu and staff, takes an order and is paid', async () => {
    live(); const c = client(), f = form();
    const r = (await c.post('/auth/signup', f)).body; expect(r).toMatchObject({ signedIn: true }); expect(r.recoveryCode).toMatch(/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    const me = (await c.get('/me')).body; expect(me).toMatchObject({ role: 'owner', outlet: { name: 'Annapurna', setupComplete: false }, user: { email: f.email } });
    const left = async () => (await c.get('/onboarding')).body.steps.filter((s: { done: boolean }) => !s.done).map((s: { key: string }) => s.key);
    expect(await left()).toEqual(['details', 'menu', 'tables', 'staff', 'upi', 'order', 'papers', 'cameras']);
    expect((await c.post('/outlet/setup', { name: 'Annapurna', address: '1 MG Road', phone: f.phone, upiVpa: 'annapurna@okicici', areas: [{ name: 'Hall', tables: 3, seats: 4 }] })).status).toBe(200);
    const cat = (await c.post('/menu/categories', { name: 'Meals' })).body, dish = (await c.post('/menu/items', { categoryId: cat.id, name: 'Thali', pricePaise: 15_000 })).body;
    const s = (await c.post('/staff', { name: 'Ravi', role: 'waiter', phone: phone() })).body, code = (await c.post(`/staff/${s.id}/login-code`)).body.code;
    const w = client(); expect((await w.post('/auth/otp/verify', { phone: s.phone, code })).status).toBe(200); await w.post('/attendance/check-in');
    const { tables } = (await c.get('/tables')).body; expect(tables.map((t: { number: number }) => t.number)).toEqual([1, 2, 3]);
    const seat = (await anon.post(`/t/${tables[0].qrToken}/session`)).body, guest = client({ 'x-table-session': seat.token });
    await guest.post('/c/cart', { menuItemId: dish.id, qty: 2 }); const o = (await guest.post('/c/orders', { idempotencyKey: 'k1' })).body;
    expect((await w.post(`/orders/${o.orderId}/confirm`)).status).toBe(200);
    const bill = (await w.post(`/sessions/${seat.sessionId}/bill`)).body; expect((await w.post(`/bills/${bill.id}/pay`, { method: 'cash' })).status).toBe(200);
    expect(await left()).toEqual(['papers', 'cameras']); expect((await c.get('/onboarding')).body.left).toBe(0);
  });
  it('gets back in with the recovery code, once, and everyone else is signed out', async () => {
    live(); const c = client(), f = form(), { recoveryCode } = (await c.post('/auth/signup', f)).body, other = client();
    expect((await other.post('/auth/login', { email: f.email, password: f.password })).status).toBe(200);
    expect((await anon.post('/auth/recover', { email: f.email, code: 'AAAAA-AAAAA-AAAAA-AAAAA', password: 'another password' })).status).toBe(400);
    const again = client(), r = await again.post('/auth/recover', { email: f.email.toUpperCase(), code: recoveryCode.toLowerCase().replaceAll('-', ' '), password: 'another password' });
    expect(r.status).toBe(200); expect(r.body.recoveryCode).not.toBe(recoveryCode); expect((await again.get('/me')).status).toBe(200);
    for (const x of [c, other]) expect((await x.get('/me')).status).toBe(401);
    expect((await anon.post('/auth/login', { email: f.email, password: f.password })).status).toBe(400);
    expect((await anon.post('/auth/recover', { email: f.email, code: recoveryCode, password: 'third password' })).status).toBe(400);
  });
  it('recovery codes cannot be guessed by trying many', async () => {
    live(); const f = form(); await client().post('/auth/signup', f); const seen = [];
    for (let i = 0; i < 7; i++) seen.push((await anon.post('/auth/recover', { email: f.email, code: `AAAAA-AAAAA-AAAAA-AAAA${i}`, password: 'another password' })).status);
    expect(seen).toEqual([400, 400, 400, 400, 400, 429, 429]);
  });
  it('registering someone else’s phone number does not capture their login', async () => {
    const t = await tenant('Honest Kitchen', 2); live(); const victim = phone(), bad = client(); await bad.post('/auth/signup', form({ phone: victim }));
    expect(await prisma.user.count({ where: { phone: victim } })).toBe(0);
    await t.owner.post('/staff', { name: 'Victim', role: 'manager', phone: victim });
    expect((await bad.get('/me')).body.outlets.map((o: { name: string }) => o.name)).toEqual(['Annapurna']);
  });
  it('one email makes one account; weak passwords and closed servers are refused', async () => {
    live(); const f = form(); expect((await client().post('/auth/signup', f)).status).toBe(200);
    expect((await client().post('/auth/signup', form({ email: f.email }))).status).toBe(409);
    expect((await client().post('/auth/signup', form({ password: 'short' }))).status).toBe(400);
    vi.stubEnv('SIGNUP', 'closed'); expect((await client().post('/auth/signup', form())).status).toBe(403); expect((await anon.get('/auth/options')).body.signup).toBe(false);
  });
  it('an owner adds a second restaurant, and the two never mix', async () => {
    const m = (await (await tenant('Staffed', 1)).staff('manager', 'Mina')).client; live(); const c = client(); await c.post('/auth/signup', form({ sampleData: true })); const first = (await c.get('/me')).body.outlet.id;
    expect((await c.get('/tables')).body.tables.length).toBeGreaterThan(0);
    expect((await c.post('/me/outlets', { name: 'Annapurna 2' })).status).toBe(200);
    const me = (await c.get('/me')).body; expect(me.outlet).toMatchObject({ name: 'Annapurna 2', setupComplete: false }); expect(me.outlets).toHaveLength(2); expect((await c.get('/tables')).body.tables).toEqual([]);
    await c.post('/me/outlet', { outletId: first }); expect((await c.get('/me')).body.outlet.id).toBe(first);
    expect((await m.post('/me/outlets', { name: 'Mine' })).status).toBe(403);
  });
});

describe('Paging', () => {
  it('walks the audit log without skipping or repeating, even while new entries arrive', async () => {
    const t = await tenant('Pager', 1), c = await t.ctx();
    await prisma.auditLog.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ outletId: t.outletId, actorName: 'x', action: 'page.test', entity: 'X', entityId: String(i), createdAt: new Date(1_700_000_000_000 + Math.floor(i / 7)) })) });
    const ids: string[] = []; let next: string | null = '';
    while (next !== null) { const r: { entries: { entityId: string }[]; next: string | null } = (await t.owner.get(`/audit?action=page.test${next ? `&after=${next}` : ''}`)).body; ids.push(...r.entries.map((e) => e.entityId)); next = r.next; if (ids.length === 50) await c.audit('page.test', 'X', 'new'); }
    expect(ids).toHaveLength(120); expect(new Set(ids).size).toBe(120);
  });
});

describe('Menu cache and photos', () => {
  it('a dish marked sold out, renamed or repriced shows at once', async () => {
    const t = await tenant('Cached', 2), w = (await t.staff('waiter', 'W')).client; await w.post('/attendance/check-in');
    const i = await addItem(t, 'Dosa', 80), d = await dine(t, w, 1, [{ menuItemId: i.id, qty: 1 }]);
    const see = async () => (await d.get('/c/menu')).body.categories.flatMap((c: { items: unknown[] }) => c.items)[0];
    expect(await see()).toMatchObject({ name: 'Dosa', soldOut: false }); await see();
    await t.owner.patch(`/menu/items/${i.id}`, { available: false }); expect(await see()).toMatchObject({ soldOut: true });
    await t.owner.patch(`/menu/items/${i.id}`, { available: true, name: 'Masala Dosa', pricePaise: 9000 }); expect(await see()).toMatchObject({ name: 'Masala Dosa', pricePaise: 9000, soldOut: false });
  });
  it('stores a dish photo as a small WebP, and gives Instagram a JPEG', async () => {
    const sharp = (await import('sharp')).default, t = await tenant('Photo', 1), i = await addItem(t, 'Idli', 40);
    const png = await sharp({ create: { width: 1800, height: 1200, channels: 3, background: '#c63', noise: { type: 'gaussian', mean: 120, sigma: 20 } } }).png().toBuffer();
    const { fileId } = (await t.owner.post(`/menu/items/${i.id}/photo`, { dataUrl: `data:image/png;base64,${png.toString('base64')}` })).body;
    const web = await anon.get(`/public/photo/${fileId}`); expect(web.res.headers.get('content-type')).toBe('image/webp'); expect(web.body.length).toBeLessThan(png.length / 5); expect((await sharp(web.body).metadata()).width).toBe(900);
    expect((await anon.get(`/public/photo/${fileId}?as=jpg`)).res.headers.get('content-type')).toBe('image/jpeg');
    expect((await t.owner.post(`/menu/items/${i.id}/photo`, { dataUrl: 'data:image/png;base64,aGVsbG8=' })).status).toBe(400);
  });
});
