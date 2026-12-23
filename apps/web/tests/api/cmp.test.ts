import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@/lib/time';
import { runReminders } from '@/server/modules/compliance';
import { prisma, setClock, tenant, type Tenant } from '../helpers';

const img = (f: string) => `data:image/jpeg;base64,${fs.readFileSync(`tests/fixtures/${f}`).toString('base64')}`;
let t: Tenant;
const today = '2026-12-24';
beforeAll(async () => { t = await tenant('Safe House', 4); await setClock(t.outletId, `${today}T10:00:00+05:30`); });

describe('TC-CMP-01 documents, readiness and reminders', () => {
  it('reads a licence photo and asks the person to confirm', async () => {
    const r = await t.owner.post('/documents/ocr', { dataUrl: img('cert-fssai.jpg') });
    expect(r.body.data).toMatchObject({ type: 'fssai_licence', number: '13626012000123', expiresOn: '2027-01-07' });
    expect(await prisma.complianceDocument.count({ where: { outletId: t.outletId } })).toBe(0);
  });
  it('the score drops with explicit reasons, and a 15-day reminder goes out once', async () => {
    const good = addDays(today, 300);
    for (const type of ['fssai_licence', 'pest_control', 'water_test', 'fire_noc', 'trade_licence']) await t.owner.post('/documents', { type, title: type, expiresOn: good });
    const before = (await t.owner.get('/compliance/readiness')).body;
    await t.owner.post('/documents', { type: 'fssai_licence', title: 'FSSAI licence', number: '1', expiresOn: addDays(today, 15), dataUrl: img('cert-fssai.jpg') });
    await t.owner.post('/documents', { type: 'pest_control', title: 'Pest control', expiresOn: addDays(today, -3) });
    const after = (await t.owner.get('/compliance/readiness')).body;
    expect(after.score).toBeLessThan(before.score);
    expect(after.reasons).toContain('Pest control expired');
    expect(after.reasons).toContain('FSSAI licence expiring in 15d');
    expect(after.parts.reduce((s: number, p: { points: number }) => s + p.points, 0)).toBe(after.score);
    await runReminders(await t.ctx());
    await runReminders(await t.ctx());
    const msgs = await prisma.message.findMany({ where: { outletId: t.outletId, type: 'compliance_reminder' } });
    expect(msgs.filter((m) => m.body.includes('FSSAI licence') && m.body.includes('15 days'))).toHaveLength(1);
    expect(msgs.filter((m) => m.body.includes('Pest control') && m.body.includes('expired'))).toHaveLength(1);
    expect(msgs[0].channel).toBe('whatsapp');
  });
  it('a missed day still sends the reminder that was due', async () => {
    await t.owner.post('/documents', { type: 'fire_noc', title: 'Fire NOC', expiresOn: addDays(today, 29) });
    await runReminders(await t.ctx());
    expect(await prisma.message.count({ where: { outletId: t.outletId, type: 'compliance_reminder', body: { contains: 'Fire NOC' } } })).toBe(1);
  });
  it('medical certificates are private to managers', async () => {
    const w = await t.staff('waiter', 'Ravi');
    const d = (await t.owner.post('/documents', { type: 'medical', title: 'Medical fitness', staffId: w.id, expiresOn: addDays(today, 100), dataUrl: img('cert-pest.jpg') })).body;
    expect((await w.client.get(`/files/${d.fileId}`)).status).toBe(403);
    expect((await t.owner.get(`/files/${d.fileId}`)).status).toBe(200);
    const other = await tenant('Nosy', 1);
    expect((await other.owner.get(`/files/${d.fileId}`)).status).toBe(404);
  });
});

describe('TC-CMP-02 honest checklists', () => {
  it('uses the server time, flags late entries, and turns a failed item into a task', async () => {
    const list = (await t.owner.get('/checklists')).body.checklists;
    const opening = list.find((c: { name: string }) => c.name === 'Opening checks');
    expect(opening).toMatchObject({ dueMin: 540, today: null });
    await setClock(t.outletId, `${today}T12:30:00+05:30`);
    const k = (await t.staff('kitchen', 'Chef')).client;
    type It = { key: string; type: string; max?: number; photoRequired?: boolean };
    const answers = Object.fromEntries((opening.items as It[]).map((i) => [i.key, i.type === 'temp' ? { value: i.max! + 6 } : { ok: true, ...(i.photoRequired ? { photo: img('label-paneer.jpg') } : {}) }]));
    const needPhoto = (opening.items as It[]).find((i) => i.photoRequired)!.key;
    expect((await k.post(`/checklists/${opening.id}/run`, { answers: { ...answers, [needPhoto]: { ok: true } } })).status).toBe(400);
    const r = await k.post(`/checklists/${opening.id}/run`, { answers, clientTime: '9:00 AM', submittedAt: '2026-12-24T03:30:00Z' });
    expect(r.status).toBe(200);
    const run = await prisma.checklistRun.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(run.late).toBe(true);
    expect(Math.abs(run.submittedAt.getTime() - Date.parse(`${today}T12:30:00+05:30`))).toBeLessThan(60_000);
    const tasks = await prisma.task.findMany({ where: { outletId: t.outletId, source: 'checklist' } });
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks[0].title).toMatch(/fridge|freezer/i);
    expect((await k.post(`/checklists/${opening.id}/run`, { answers })).status).toBe(409);
  });
  it('a task is closed with a note about what was done', async () => {
    const task = await prisma.task.findFirstOrThrow({ where: { outletId: t.outletId, status: 'open' } });
    expect((await t.owner.patch(`/tasks/${task.id}`, { status: 'done' })).status).toBe(400);
    expect((await t.owner.patch(`/tasks/${task.id}`, { status: 'done', resolution: 'Reset thermostat, now 3 C' })).body.status).toBe('done');
  });
});

describe('TC-CMP-03 inspection report', () => {
  it('builds the PDF in well under 30 seconds', async () => {
    const at = performance.now();
    const r = await t.owner.get('/compliance/inspection.pdf');
    expect(performance.now() - at).toBeLessThan(30_000);
    expect(r.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(r.body.length).toBeGreaterThan(8000);
  });
  it('CMP-05: an improvement notice gets a response pack', async () => {
    const n = (await t.owner.post('/notices', { refNo: 'IN/26/118', authority: 'FSO Hyderabad', issuedOn: '2026-12-20', deadline: '2027-01-04', items: ['Cover the waste bins'] })).body;
    await t.owner.patch(`/notices/${n.id}/items/0`, { done: true, note: 'Pedal bins fitted' });
    expect((await t.owner.get(`/notices/${n.id}/response.pdf`)).body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
