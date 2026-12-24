import fs from 'node:fs';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dispatchDue } from '@/server/messaging';
import { createBackup, restoreBackup } from '@/server/backup';
import { fingerprint } from '@/server/portability';
import { addItem, dine, prisma, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, dal: string;
beforeAll(async () => {
  t = await tenant('Local House', 6);
  w = (await t.staff('waiter')).client;
  await w.post('/attendance/check-in');
  dal = (await addItem(t, 'Dal', 100)).id;
  process.env.DEPLOYMENT_MODE = 'onprem';
  process.env.LAN_URL = 'http://192.168.1.10:3000';
  process.env.NETWORK_PROBE = '127.0.0.1:1'; // nothing listens here: no internet
});
afterAll(() => { process.env.DEPLOYMENT_MODE = 'cloud'; });

describe('TC-ONP-01 a full day without internet', () => {
  it('orders, kitchen, bill, checklist and AI all work; messages wait and then go out', async () => {
    const d = await dine(t, w, 1, [{ menuItemId: dal, qty: 2 }]);
    await d.post('/c/customer', { phone: '9848055555' });
    const b = (await w.post(`/sessions/${d.sessionId}/bill`)).body;
    await d.post('/c/bill/whatsapp', { phone: '9848055555' });
    expect((await w.post(`/bills/${b.id}/pay`, { method: 'cash' })).status).toBe(200);
    const list = (await t.owner.get('/checklists')).body.checklists.find((c: { name: string }) => c.name === 'Closing checks');
    const answers = Object.fromEntries(list.items.map((i: { key: string; type: string }) => [i.key, i.type === 'temp' ? { value: 3 } : { ok: true }]));
    expect((await t.owner.post(`/checklists/${list.id}/run`, { answers })).status).toBe(200);
    expect((await t.owner.post('/ai/describe', { name: 'Dal' })).status).toBe(200);
    await dispatchDue();
    const wa = () => prisma.message.findMany({ where: { outletId: t.outletId, channel: 'whatsapp' } });
    const waiting = await wa();
    expect(waiting.length).toBeGreaterThanOrEqual(2);
    expect(waiting.every((m) => m.status === 'pending_network')).toBe(true);
    expect((await prisma.message.findMany({ where: { outletId: t.outletId, channel: 'push' } })).every((m) => m.status === 'sent')).toBe(true); // in-app alerts need only the LAN
    expect(waiting[0].link + waiting[0].body).toContain('192.168.1.10');
    const internet = net.createServer((s) => s.end());
    await new Promise<void>((ok) => internet.listen(0, '127.0.0.1', ok));
    process.env.NETWORK_PROBE = `127.0.0.1:${(internet.address() as AddressInfo).port}`;
    await dispatchDue();
    expect((await wa()).every((m) => m.status === 'sent')).toBe(true);
    internet.close();
  });
});

describe('ORD-09 thermal printer', () => {
  it('prints the KOT on confirm over the LAN, and a dead printer never blocks an order', async () => {
    const got: Buffer[] = [];
    const printer = net.createServer((s) => s.on('data', (x) => got.push(x)));
    await new Promise<void>((ok) => printer.listen(0, '127.0.0.1', ok));
    await t.owner.patch('/outlet/settings', { settings: { printerHost: `127.0.0.1:${(printer.address() as AddressInfo).port}` } });
    await dine(t, w, 2, [{ menuItemId: dal, qty: 3, notes: 'no onion' }]);
    await expect.poll(() => Buffer.concat(got).toString('latin1'), { timeout: 5000 }).toContain('3 x Dal');
    const text = Buffer.concat(got);
    expect(text.toString('latin1')).toContain('TABLE 2');
    expect(text.toString('latin1')).toContain('no onion');
    expect(text.subarray(0, 2)).toEqual(Buffer.from([0x1b, 0x40])); // reset
    expect(text.includes(Buffer.from([0x1d, 0x56]))).toBe(true); // paper cut
    printer.close();
    await t.owner.patch('/outlet/settings', { settings: { printerHost: '127.0.0.1:1' } });
    await dine(t, w, 3, [{ menuItemId: dal, qty: 1 }]);
    await expect.poll(async () => prisma.alert.count({ where: { outletId: t.outletId, kind: 'printer' } }), { timeout: 5000 }).toBe(1);
  });
});

describe('TC-ONP-02 backup and restore', () => {
  it('brings back every invoice, audit entry and file exactly', async () => {
    const dir = process.env.DATA_DIR!, before = await fingerprint(t.outletId);
    const file = await createBackup(path.join(dir, 'backups'));
    expect(fs.statSync(file).mode & 0o077).toBe(0); // readable only by the service user
    await prisma.$disconnect();
    for (const f of fs.readdirSync(dir).filter((x) => x.startsWith('app.db'))) fs.rmSync(path.join(dir, f));
    fs.rmSync(path.join(dir, 'files'), { recursive: true, force: true });
    await restoreBackup(file);
    expect(await fingerprint(t.outletId)).toEqual(before);
    expect(before.Bill).toBeDefined();
    expect(before.AuditLog).toBeDefined();
  });
  it('a damaged backup is refused and current data is left alone', async () => {
    const dir = process.env.DATA_DIR!, now = await fingerprint(t.outletId);
    const file = await createBackup(path.join(dir, 'backups'));
    const raw = fs.readFileSync(file);
    raw[raw.length >> 1] ^= 0xff;
    fs.writeFileSync(file, raw);
    await expect(restoreBackup(file)).rejects.toThrow();
    expect(await fingerprint(t.outletId)).toEqual(now);
  });
});
