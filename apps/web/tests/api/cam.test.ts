import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeEvidence, tableTimers } from '@/server/modules/cameras';
import { addItem, advance, client, dineAndPay, order, prisma, scan, tenant, type Client, type Tenant } from '../helpers';

const jpg = `data:image/jpeg;base64,${fs.readFileSync('tests/fixtures/eval/clean-t1-0.jpg').toString('base64')}`;
let t: Tenant, w: Awaited<ReturnType<Tenant['staff']>>, srv: http.Server, dal: string;
const cam: Record<string, string> = {};
const vision: Client = client({ 'x-vision-secret': 'vision-test-secret' });
const table = async (n: number) => prisma.diningTable.findFirstOrThrow({ where: { outletId: t.outletId, number: n } });
const tick = async (extra: object = {}, n = 4) => (await vision.post('/vision/ingest', { cameraId: cam.dining, health: 'ok', tables: { [(await table(n)).id]: extra }, checks: [], events: [] })).body;
const check = async (items: boolean, n = 4) => vision.post('/vision/ingest', { cameraId: cam.dining, health: 'ok', tables: {}, checks: [{ tableId: (await table(n)).id, items, confidence: 0.9, model: 'test-vlm' }], events: [] });
/** People leave: camera sees nobody for longer than the vacate time. */
const leave = async (n = 4) => { await tick({ occupied: false }, n); await advance(t.outletId, 31); return tick({ occupied: false }, n); };

beforeAll(async () => {
  // Stand-in for the vision service's setup probe; the real service is exercised by pytest and the camera e2e test.
  srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c)).on('end', () => {
      const b = JSON.parse(raw) as { role: string; polygons: Record<string, unknown>; source: string };
      res.setHeader('content-type', 'application/json');
      if (b.source.includes('dead')) { res.statusCode = 422; return res.end('{"detail":"No picture from this camera"}'); }
      const [width, height] = b.role === 'dining' ? [640, 360] : b.role === 'kitchen' ? [640, 480] : [352, 288];
      res.end(JSON.stringify({ snapshot: jpg, report: { width, height, score: 80, tables: Object.fromEntries(Object.keys(b.polygons).map((k) => [k, { pixels: 90, ok: true }])), uses: [{ key: 'table_occupancy', rating: 'good', allowed: true }, { key: 'table_clean', rating: 'moderate', allowed: true }, { key: 'head_cover', rating: 'best_effort', allowed: true }, { key: 'night_pest', rating: 'best_effort', allowed: true }, { key: 'gloves', rating: 'not_supported', allowed: false }, { key: 'floor_spills', rating: 'not_supported', allowed: false }] } }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.VISION_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  t = await tenant('Camera House', 12);
  w = await t.staff('waiter', 'Ravi');
  await w.client.post('/attendance/check-in');
  await t.staff('manager', 'Meera');
  dal = (await addItem(t, 'Dal', 100)).id;
});
afterAll(() => { srv.close(); });

describe('TC-CAM-01 three low-resolution cameras, no more', () => {
  it('accepts three with a suitability report and refuses a fourth', async () => {
    for (const [role, sourceType, source] of [['dining', 'rtsp', 'rtsp://admin:pa55@192.168.1.20/sub'], ['kitchen', 'http', 'http://192.168.1.21/snap.jpg'], ['wash', 'rtsp', 'rtsp://192.168.1.22/sub']]) {
      const r = await t.owner.post('/cameras', { name: role, role, sourceType, source });
      expect(r.status).toBe(200);
      cam[role] = r.body.id;
      expect(r.body.suitability).toMatchObject({ width: expect.any(Number), score: 80 });
      expect(r.body.width).toBeLessThan(1280);
    }
    const four = await t.owner.post('/cameras', { name: 'Extra', role: 'dining', sourceType: 'rtsp', source: 'rtsp://x/1' });
    expect(four.status).toBe(409);
    expect(four.body.error).toMatch(/3 cameras/);
  });
  it('stores the camera password encrypted and never sends it to the browser', async () => {
    expect((await prisma.camera.findUniqueOrThrow({ where: { id: cam.dining } })).sourceEnc).not.toContain('pa55');
    expect(JSON.stringify((await t.owner.get('/cameras')).body)).not.toContain('pa55');
    expect((await vision.get('/vision/config')).body.cameras.find((c: { id: string }) => c.id === cam.dining).source).toContain('pa55');
    expect((await client({ 'x-vision-secret': 'wrong' }).get('/vision/config')).status).toBe(401);
  });
  it('unsupported detections cannot be switched on', async () => {
    expect((await t.owner.put(`/cameras/${cam.kitchen}/detections`, { keys: ['gloves'] })).status).toBe(400);
    expect((await t.owner.put(`/cameras/${cam.kitchen}/detections`, { keys: ['head_cover'] })).status).toBe(200);
  });
  it('says so when the camera gives no picture', async () => {
    await t.owner.del(`/cameras/${cam.wash}`);
    const r = await t.owner.post('/cameras', { name: 'wash', role: 'wash', sourceType: 'rtsp', source: 'rtsp://dead/1' });
    expect(r.status).toBe(422);
    cam.wash = (await t.owner.post('/cameras', { name: 'wash', role: 'wash', sourceType: 'rtsp', source: 'rtsp://ok/1' })).body.id;
  });
  it('links a drawn shape to a table', async () => {
    const zones = await Promise.all([1, 2, 3, 4, 5].map(async (n) => ({ kind: 'table', tableId: (await table(n)).id, polygon: [[0, 0], [90, 0], [90, 90], [0, 90]] })));
    expect((await t.owner.put(`/cameras/${cam.dining}/zones`, { zones })).body.suitability.tables[zones[0].tableId]).toMatchObject({ ok: true });
    expect((await t.owner.put(`/cameras/${cam.dining}/zones`, { zones: [{ kind: 'table', tableId: 'nope', polygon: [[0, 0], [1, 0], [1, 1]] }] })).status).toBe(404);
  });
});

describe('TC-CAM-02 occupancy', () => {
  it('camera marks the table occupied; the waiter is told when nobody orders', async () => {
    await tick({ occupied: true });
    expect(await table(4)).toMatchObject({ state: 'occupied', stateSource: 'camera' });
    await tableTimers(await t.ctx());
    expect(await prisma.alert.count({ where: { outletId: t.outletId, kind: 'seated_no_order' } })).toBe(0);
    await advance(t.outletId, 5 * 60 + 1);
    await tableTimers(await t.ctx());
    await tableTimers(await t.ctx());
    const a = await prisma.alert.findMany({ where: { outletId: t.outletId, kind: 'seated_no_order' } });
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ title: 'Table 4 seated, no order yet', targetStaffId: w.id });
  });
  it('guests hidden from view do not lose their unpaid table', async () => {
    const id = await order(await scan(t, 4), [{ menuItemId: dal, qty: 1 }]);
    await w.client.post(`/orders/${id}/confirm`);
    await leave();
    expect((await table(4)).state).toBe('occupied');
    const s = await prisma.tableSession.findFirstOrThrow({ where: { tableId: (await table(4)).id, status: 'open' } });
    const b = (await w.client.post(`/sessions/${s.id}/bill`)).body;
    await w.client.post(`/bills/${b.id}/pay`, { method: 'cash' });
  });
});

describe('TC-CAM-03 POS and camera together', () => {
  it('paid, dishes left, then cleared', async () => {
    expect((await table(4)).state).toBe('vacated_needs_cleaning');
    expect((await tick({ occupied: true })).checkTables).toEqual([]); // guests still getting up
    expect((await table(4)).state).toBe('vacated_needs_cleaning');
    const id = (await table(4)).id;
    expect((await leave()).checkTables).toEqual([id]);
    await check(true);
    expect((await table(4)).state).toBe('vacated_needs_cleaning');
    await advance(t.outletId, 3 * 60 + 1);
    await tableTimers(await t.ctx());
    await tableTimers(await t.ctx());
    const a = await prisma.alert.findMany({ where: { outletId: t.outletId, kind: 'needs_cleaning' } });
    expect(a).toHaveLength(1);
    await tick({ occupied: true }); // someone comes to clear it
    expect((await table(4)).state).toBe('cleaning');
    await tick({ occupied: false });
    await check(false);
    expect(await table(4)).toMatchObject({ state: 'vacant_clean', stateSource: 'vision' });
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: a[0].id } })).status).toBe('resolved');
  });
  it('a late answer from the vision model cannot free a table that has new guests', async () => {
    await tick({ occupied: true });
    expect((await table(4)).state).toBe('occupied');
    await check(false);
    expect((await table(4)).state).toBe('occupied');
  });
});

describe('TC-CAM-04 staff override', () => {
  it('wins at once and is logged against the AI\'s view', async () => {
    await dineAndPay(t, w.client, 5, [{ menuItemId: dal, qty: 1 }]);
    await leave(5); await check(true, 5);
    const id = (await table(5)).id;
    expect((await w.client.post(`/tables/${id}/state`, { state: 'vacant_clean' })).status).toBe(200);
    expect(await table(5)).toMatchObject({ state: 'vacant_clean', stateSource: 'staff' });
    expect(await prisma.tableStateChange.findFirstOrThrow({ where: { tableId: id, isOverride: true } })).toMatchObject({ aiState: 'vacated_needs_cleaning', source: 'staff' });
    await check(true, 5); // the camera disagrees, but staff said clean
    expect((await table(5)).state).toBe('vacant_clean');
    const acc = (await t.owner.get('/cameras/accuracy')).body;
    expect(acc.cleaning).toMatchObject({ overrides: 1 });
    expect(acc.cleaning.decisions).toBeGreaterThanOrEqual(1);
  });
  it('a table with an unpaid bill cannot be marked clean by mistake', async () => {
    await w.client.post('/sessions', { tableId: (await table(2)).id });
    const s = await prisma.tableSession.findFirstOrThrow({ where: { tableId: (await table(2)).id } });
    await w.client.post(`/sessions/${s.id}/orders`, { items: [{ menuItemId: dal, qty: 1 }] });
    expect((await w.client.post(`/tables/${(await table(2)).id}/state`, { state: 'vacant_clean' })).status).toBe(409);
  });
});

describe('TC-CAM-05 camera health', () => {
  it('opens one incident per problem, closes it on recovery, and keeps it apart from hygiene events', async () => {
    const send = (health: string) => vision.post('/vision/ingest', { cameraId: cam.kitchen, health, tables: {}, checks: [], events: [] });
    for (const h of ['too_dark', 'too_dark', 'blurred', 'blocked_or_moved']) await send(h);
    const all = await prisma.cameraHealthIncident.findMany({ where: { cameraId: cam.kitchen }, orderBy: { startedAt: 'asc' } });
    expect(all.map((i) => i.kind)).toEqual(['too_dark', 'blurred', 'blocked_or_moved']);
    expect(all.filter((i) => !i.endedAt)).toHaveLength(1);
    await send('ok');
    expect(await prisma.cameraHealthIncident.count({ where: { cameraId: cam.kitchen, endedAt: null } })).toBe(0);
    expect(await prisma.visionEvent.count({ where: { outletId: t.outletId } })).toBe(0);
  });
  it('a silent camera is reported offline', async () => {
    await prisma.camera.update({ where: { id: cam.kitchen }, data: { lastSeenAt: new Date(Date.now() - 120_000) } });
    await tableTimers(await t.ctx());
    expect((await prisma.camera.findUniqueOrThrow({ where: { id: cam.kitchen } })).health).toBe('offline');
  });
});

describe('TC-CAM-06 event review', () => {
  const event = (extra: object = {}) => ({ cameraId: cam.kitchen, health: 'ok', tables: {}, checks: [], events: [{ type: 'head_cover', label: 'Head cover may be missing', zone: 'Cooking line', confidence: 0.6, model: 'yolox-nano + rules', experimental: true, evidence: jpg, facesBlurred: true, ...extra }] });
  it('refuses a picture that was not blurred', async () => {
    expect((await vision.post('/vision/ingest', event({ facesBlurred: false }))).status).toBe(400);
    expect(await prisma.visionEvent.count({ where: { outletId: t.outletId } })).toBe(0);
  });
  it('waits for review; confirming opens a task; dismissing does not', async () => {
    await vision.post('/vision/ingest', event());
    await vision.post('/vision/ingest', event({ type: 'night_pest', label: 'Small moving object at night' }));
    const { events } = (await t.owner.get('/vision-events')).body;
    expect(events).toHaveLength(2);
    expect(events.every((e: { status: string }) => e.status === 'needs_review')).toBe(true);
    const pest = events.find((e: { type: string }) => e.type === 'night_pest'), head = events.find((e: { type: string }) => e.type === 'head_cover');
    await t.owner.post(`/vision-events/${pest.id}/review`, { status: 'confirmed', note: 'Rat near the door' });
    await t.owner.post(`/vision-events/${head.id}/review`, { status: 'dismissed' });
    const tasks = await prisma.task.findMany({ where: { outletId: t.outletId, source: 'camera' } });
    expect(tasks.map((x) => x.sourceId)).toEqual([pest.id]);
    expect((await w.client.get('/vision-events')).status).toBe(403);
    // TC-PLT-01: evidence never crosses tenants
    const other = await tenant('Nosy', 1);
    expect((await other.owner.get(`/files/${pest.evidenceFileId}`)).status).toBe(404);
    expect((await other.owner.post(`/vision-events/${head.id}/review`, { status: 'confirmed' })).status).toBe(404);
  });
  it('CAM-18: evidence is deleted after the retention period, the record stays', async () => {
    await advance(t.outletId, 8 * 86_400);
    await purgeEvidence(await t.ctx());
    expect(await prisma.fileAsset.count({ where: { outletId: t.outletId, kind: 'evidence' } })).toBe(0);
    expect(await prisma.visionEvent.count({ where: { outletId: t.outletId } })).toBe(2);
  });
});
