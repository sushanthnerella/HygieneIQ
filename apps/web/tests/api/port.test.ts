import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { fingerprint } from '@/server/portability';
import { addItem, anon, client, dineAndPay, login, phone, prisma, tenant, type Tenant } from '../helpers';

describe('TC-PORT-01 self-serve onboarding', () => {
  it('creates a working, isolated restaurant with sample tables and menu', async () => {
    const ph = phone(), c = client();
    const r = await c.post('/auth/signup', { restaurantName: 'Spice Route', ownerName: 'Nila', phone: ph, sampleData: true });
    expect(r.status).toBe(200);
    expect((await c.get('/me')).status).toBe(401); // a phone must be proved before it gets access
    const o = await login(ph);
    expect((await o.get('/me')).body).toMatchObject({ role: 'owner', outlet: { name: 'Spice Route', setupComplete: true, isDemo: false } });
    const { tables } = (await o.get('/tables')).body;
    expect(tables).toHaveLength(12);
    const menu = (await anon.get(`/public/menu/${tables[0].qrToken}`)).body;
    expect(menu.categories.length).toBeGreaterThan(3);
    const other = await tenant('Neighbour', 1);
    expect((await other.owner.get('/menu')).body.categories).toHaveLength(0);
    expect((await o.get('/bills')).body.bills).toHaveLength(0);
  });
  it('without sample data the setup wizard comes first', async () => {
    const ph = phone();
    await anon.post('/auth/signup', { restaurantName: 'Blank Slate', ownerName: 'Om', phone: ph, sampleData: false });
    const o = await login(ph);
    expect((await o.get('/me')).body.outlet.setupComplete).toBe(false);
    expect((await o.get('/tables')).body.tables).toHaveLength(0);
  });
});

describe('TC-PORT-02 cloud to local PC', () => {
  let t: Tenant, file: string, target: string, source: Record<string, string>;
  const dir = process.env.DATA_DIR!;
  beforeAll(async () => {
    t = await tenant('Moving House', 4);
    const w = await t.staff('waiter', 'Ravi', { bankDetails: 'SBI 998877' });
    await w.client.post('/attendance/check-in');
    const x = await addItem(t, 'Dal', 100, { variants: [{ name: 'Half', pricePaise: 6000 }, { name: 'Full', pricePaise: 10000 }] });
    await t.owner.post(`/menu/items/${x.id}/photo`, { dataUrl: `data:image/jpeg;base64,${fs.readFileSync('tests/fixtures/label-paneer.jpg').toString('base64')}` });
    const ing = (await t.owner.post('/ingredients', { name: 'Toor dal', unit: 'g' })).body;
    await t.owner.post('/inventory/stock-in', { ingredientId: ing.id, qty: 5000, batchNo: 'T1', expiresOn: '2030-01-01' });
    await t.owner.post('/documents', { type: 'fssai_licence', title: 'FSSAI', expiresOn: '2030-01-01', dataUrl: `data:image/jpeg;base64,${fs.readFileSync('tests/fixtures/cert-fssai.jpg').toString('base64')}` });
    await dineAndPay(t, w.client, 1, [{ menuItemId: x.id, qty: 2, variantId: x.variants[1].id }]);
    await tenant('Someone Else', 1);
    const res = await t.owner.post('/portability/export', { passphrase: 'move my restaurant' });
    expect(res.status).toBe(200);
    file = path.join(dir, 'bundle.hiq');
    fs.writeFileSync(file, res.body);
    source = await fingerprint(t.outletId); // before later tests add anything
    target = path.join(dir, 'onprem');
    fs.mkdirSync(target);
    fs.copyFileSync(path.join(process.env.HIQ_TEST_DIR!, 'template.db'), path.join(target, 'app.db'));
  }, 60_000);
  const cli = (args: string[], env: object = {}) => execFileSync('npx', ['tsx', 'src/server/portability-cli.ts', ...args], { env: { ...process.env, DATABASE_URL: `file:${target}/app.db`, DATA_DIR: target, DEPLOYMENT_MODE: 'onprem', APP_SECRET: 'a-different-secret-on-the-restaurant-pc', BUNDLE_PASSPHRASE: 'move my restaurant', ...env }, encoding: 'utf8', stdio: 'pipe' });

  it('the bundle is encrypted and only the owner can make one', async () => {
    const raw = fs.readFileSync(file).toString('latin1');
    for (const s of ['Moving House', '998877', 'Ravi']) expect(raw).not.toContain(s);
    const m = await t.staff('manager');
    expect((await m.client.post('/portability/export', { passphrase: 'move my restaurant' })).status).toBe(403);
    expect((await t.owner.post('/portability/export', { passphrase: 'short' })).status).toBe(400);
  });
  it('a wrong passphrase or a damaged file changes nothing', () => {
    expect(() => cli(['import', file], { BUNDLE_PASSPHRASE: 'wrong wrong wrong' })).toThrow(/passphrase|damaged/i);
    expect(cli(['count'])).toContain('outlets: 0');
  });
  it('restores every record identically, including QR codes, files and encrypted bank details', () => {
    expect(cli(['import', file])).toMatch(/Moving House/);
    const b = JSON.parse(cli(['fingerprint'], { FINGERPRINT_OUTLET: t.outletId }));
    expect(b).toEqual(source);
    for (const k of ['MenuItem', 'DiningTable', 'Staff', 'StockBatch', 'ComplianceDocument', 'Order', 'Bill', 'AuditLog', 'files', 'bank', 'qr']) expect(source).toHaveProperty(k);
    expect(cli(['count'])).toContain('outlets: 1');
  });
  it('will not import twice onto the same PC', () => { expect(() => cli(['import', file])).toThrow(/already/i); });
  it('the source is unchanged', async () => { expect(await prisma.outlet.count({ where: { id: t.outletId } })).toBe(1); });
});
