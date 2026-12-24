import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { runExpiryAlerts } from '@/server/modules/inventory';
import { addItem, order, prisma, scan, setClock, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, paneer: string;
beforeAll(async () => {
  t = await tenant('Stock House', 4);
  await setClock(t.outletId, '2026-12-24T10:00:00+05:30');
  w = (await t.staff('waiter')).client;
  await w.post('/attendance/check-in');
  await t.staff('manager', 'Meera');
  paneer = (await t.owner.post('/ingredients', { name: 'Paneer', unit: 'g', reorderLevel: 1000, costPaise: 38 })).body.id;
});
const batches = () => prisma.stockBatch.findMany({ where: { ingredientId: paneer }, orderBy: { expiresOn: 'asc' } });

describe('TC-INV-01 stock-in from a label photo', () => {
  it('pre-fills the form; stock changes only after the person confirms', async () => {
    const dataUrl = `data:image/jpeg;base64,${fs.readFileSync('tests/fixtures/label-paneer.jpg').toString('base64')}`;
    const r = (await t.owner.post('/inventory/ocr', { dataUrl })).body;
    expect(r.data).toMatchObject({ batchNo: 'B42', expiresOn: '2027-01-05' });
    expect(r.ingredientId).toBe(paneer); // "Heritage Fresh Paneer" matched to Paneer
    expect(await batches()).toHaveLength(0);
    const s = await t.owner.post('/inventory/stock-in', { ingredientId: paneer, qty: 1000, batchNo: r.data.batchNo, expiresOn: r.data.expiresOn, costPaise: 40, dataUrl });
    expect(s.status).toBe(200);
    expect((await batches())[0]).toMatchObject({ batchNo: 'B42', expiresOn: '2027-01-05', qtyLeft: 1000 });
  });
});
describe('TC-INV-02 use-first list and expiry alerts', () => {
  it('sorts by expiry and warns only about the batch close to expiry', async () => {
    await prisma.stockBatch.deleteMany({ where: { ingredientId: paneer } });
    for (const [batchNo, expiresOn] of [['C', '2027-01-08'], ['A', '2026-12-26'], ['B', '2026-12-30']]) await t.owner.post('/inventory/stock-in', { ingredientId: paneer, qty: 500, batchNo, expiresOn });
    const list = (await t.owner.get('/inventory/use-first')).body.batches;
    expect(list.map((b: { batchNo: string }) => b.batchNo)).toEqual(['A', 'B', 'C']);
    expect(list[0].daysLeft).toBe(2);
    await runExpiryAlerts(await t.ctx());
    const m = await prisma.message.findMany({ where: { outletId: t.outletId, type: 'expiry_alert' } });
    expect(m).toHaveLength(2); // owner and manager
    expect(m[0].body).toContain('Paneer');
    expect((m[0].payload as { batches: string[] }).batches).toHaveLength(1);
    expect(await prisma.alert.count({ where: { outletId: t.outletId, kind: 'stock_expiry' } })).toBe(1);
  });
});
describe('TC-INV-03 recipe deduction', () => {
  it('confirming 2 Paneer Tikka takes 300 g from the earliest batch, skipping expired stock', async () => {
    await prisma.stockBatch.create({ data: { outletId: t.outletId, ingredientId: paneer, batchNo: 'OLD', qtyIn: 900, qtyLeft: 900, expiresOn: '2026-12-20', receivedAt: new Date() } });
    const tikka = await addItem(t, 'Paneer Tikka', 260);
    expect((await t.owner.put(`/menu/items/${tikka.id}/recipe`, { lines: [{ ingredientId: paneer, qty: 150 }] })).status).toBe(200);
    const id = await order(await scan(t, 1), [{ menuItemId: tikka.id, qty: 2 }]);
    const left = async () => Object.fromEntries((await batches()).map((b) => [b.batchNo, b.qtyLeft]));
    expect((await left()).A).toBe(500);
    await w.post(`/orders/${id}/confirm`);
    expect(await left()).toEqual({ OLD: 900, A: 200, B: 500, C: 500 });
    const id2 = await order(await scan(t, 2), [{ menuItemId: tikka.id, qty: 3 }]);
    await w.post(`/orders/${id2}/confirm`);
    expect(await left()).toEqual({ OLD: 900, A: 0, B: 250, C: 500 });
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id2 } });
    await t.owner.post(`/order-items/${item.id}/void`, { reason: 'Changed mind' }); // not cooked yet, so the stock comes back
    expect(await left()).toEqual({ OLD: 900, A: 200, B: 500, C: 500 });
  });
  it('INV-06: wastage is logged with reason and cost, and cannot exceed the batch', async () => {
    const old = (await batches()).find((b) => b.batchNo === 'OLD')!;
    expect((await t.owner.post('/inventory/waste', { batchId: old.id, qty: 901, reason: 'expired' })).status).toBe(400);
    await t.owner.post('/inventory/waste', { batchId: old.id, qty: 900, reason: 'expired' });
    const m = await prisma.stockMovement.findFirstOrThrow({ where: { batchId: old.id, type: 'waste' } });
    expect(m).toMatchObject({ qty: 900, reason: 'expired', costPaise: 900 * 40 }); // the last purchase was at 40 paise a gram
  });
  it('running out is recorded, never blocks service, and shows as low stock', async () => {
    const big = await addItem(t, 'Paneer Feast', 900);
    await t.owner.put(`/menu/items/${big.id}/recipe`, { lines: [{ ingredientId: paneer, qty: 5000 }] });
    const id = await order(await scan(t, 3), [{ menuItemId: big.id, qty: 1 }]);
    expect((await w.post(`/orders/${id}/confirm`)).status).toBe(200);
    const inv = (await t.owner.get('/inventory')).body.ingredients.find((i: { id: string }) => i.id === paneer);
    expect(inv).toMatchObject({ stock: 0, low: true });
    expect(await prisma.stockMovement.count({ where: { ingredientId: paneer, type: 'short' } })).toBe(1);
  });
});

describe('label reading order (ADR-101)', () => {
  it('trusts the exact reader over the model, and never keeps a licence number of the wrong length', async () => {
    const http = await import('node:http');
    const srv = http.createServer((_q, r) => r.end(JSON.stringify({ message: { content: '{"type":"fssai_licence","number":"1362601200123","issuedOn":null,"expiresOn":"2027-01-07"}' } })));
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { AI_PROVIDER: 'ollama', OLLAMA_URL: `http://127.0.0.1:${(srv.address() as { port: number }).port}` });
    const url = (f: string) => `data:image/jpeg;base64,${fs.readFileSync(`tests/fixtures/${f}`).toString('base64')}`;
    const good = (await t.owner.post('/documents/ocr', { dataUrl: url('cert-fssai.jpg') })).body;
    expect(good).toMatchObject({ model: 'tesseract', data: { number: '13626012000123' } });
    const blank = (await t.owner.post('/documents/ocr', { dataUrl: url('eval/clean-t1-0.jpg') })).body; // nothing readable: the model is asked
    expect(blank.model).not.toBe('tesseract');
    expect(blank.data).toMatchObject({ number: '', expiresOn: '2027-01-07' });
    srv.close();
    process.env.AI_PROVIDER = 'fallback';
  });
});
