import { beforeAll, describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { client, prisma, tenant, type Client, type Reply, type Tenant } from '../helpers';
import { streamLink } from '@/lib/cctv';

/** TC-CAM-07: cameras behind the restaurant's router, seen by a hosted server. The restaurant's PC is played by this test. */
let t: Tenant, other: Tenant, pc: Client, camId: string;
const PIC = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
const report = { width: 640, height: 360, score: 80, tables: {}, people: 0, uses: [{ key: 'table_occupancy', label: 'Occupied or vacant', rating: 'good', why: 'x', allowed: true }] };
const download = async (o: Client) => { const r = await o.post('/cameras/link'); expect(r.status).toBe(200); const z = unzipSync(new Uint8Array(r.body)); return { z, cfg: JSON.parse(Buffer.from(z['hygieneiq-camera-link/link.json']).toString()) as { web: string; key: string } }; };
/** Asks for work until there is some, does it, and returns what the web request got. */
async function during(req: Promise<Reply>, work: (job: { id: string; kind: string; input: { source?: string } }) => object): Promise<Reply> {
  for (let i = 0; i < 60; i++) { const { job } = (await pc.get('/vision/config')).body; if (job) { expect((await pc.post('/vision/job', { id: job.id, ...work(job) })).status).toBe(200); break; } await new Promise((r) => setTimeout(r, 30)); }
  return req;
}
beforeAll(async () => { t = await tenant('Linked', 3); other = await tenant('Other', 3); });

describe('TC-CAM-07 camera link', () => {
  it('says plainly that the PC program is not running', async () => {
    const r = await t.owner.post('/cameras', { name: 'Hall', role: 'dining', sourceType: 'rtsp', source: 'rtsp://a:b@192.168.1.9/x', viaLink: true });
    expect(r.status).toBe(503); expect(r.body.error).toContain('camera link is not running');
  });
  it('downloads a program with this restaurant’s own key and everything it needs', async () => {
    const { z, cfg } = await download(t.owner); pc = client({ 'x-camera-link': cfg.key, 'x-computer': 'BILLING-PC' });
    for (const f of ['START-WINDOWS.bat', 'setup-windows.ps1', 'start-mac-linux.sh', 'README.txt', 'requirements.txt', 'app/link.py', 'app/runner.py', 'models/yolox_nano.onnx']) expect(Object.keys(z)).toContain(`hygieneiq-camera-link/${f}`);
    expect(await prisma.cameraLink.findUnique({ where: { outletId: t.outletId } })).toMatchObject({ lastSeenAt: null }); expect(JSON.stringify(await prisma.cameraLink.findMany())).not.toContain(cfg.key);
    expect((await pc.get('/vision/config')).body).toEqual({ cameras: [], job: null, watched: [] });
    expect((await t.owner.get('/cameras')).body.link).toMatchObject({ online: true, computer: 'BILLING-PC' });
  });
  it('finds cameras, then adds one; its password never comes back to the browser', async () => {
    expect((await during(t.owner.post('/cameras/link/discover'), (j) => { expect(j.kind).toBe('discover'); return { ok: true, data: { found: [{ host: '192.168.1.20', maker: 'Dahua Rtsp Server' }] } }; })).body.found).toHaveLength(1);
    const source = streamLink({ brand: 'cpplus', host: '192.168.1.20', user: 'admin', password: 'p@ss#1', channel: 2 });
    const r = await during(t.owner.post('/cameras', { name: 'Hall', role: 'dining', sourceType: 'rtsp', source, viaLink: true }), (j) => { expect(j).toMatchObject({ kind: 'probe', input: { source } }); return { ok: true, data: { snapshot: PIC, report } }; });
    expect(r.status).toBe(200); camId = r.body.id; expect(r.body).toMatchObject({ viaLink: true, width: 640, sourceLabel: '192.168.1.20:554' }); expect(JSON.stringify(r.body)).not.toContain('p%40ss');
    expect((await pc.get('/vision/config')).body.cameras).toMatchObject([{ id: camId, source }]);
  });
  it('passes on why a camera could not be reached, and refuses a made-up answer', async () => {
    const add = () => t.owner.post('/cameras', { name: 'K', role: 'kitchen', sourceType: 'rtsp', source: 'rtsp://a:b@192.168.1.21/x', viaLink: true });
    expect(await during(add(), () => ({ ok: false, error: 'No picture from this camera.' }))).toMatchObject({ status: 422, body: { error: 'No picture from this camera.' } });
    expect((await during(add(), () => ({ ok: true, data: { snapshot: 'data:text/html;base64,PGI+', report: {} } }))).status).toBe(400);
    expect((await pc.post('/vision/job', { id: 'guess', ok: true, data: {} })).status).toBe(404);
  });
  it('sends live pictures only while someone is looking', async () => {
    const live = () => t.owner.get(`/cameras/${camId}/live.jpg`); expect((await pc.get('/vision/config')).body.watched).toEqual([]);
    expect((await live()).status).toBe(404); expect((await pc.get('/vision/config')).body.watched).toEqual([camId]);
    expect((await pc.post(`/vision/frame/${camId}`, { image: PIC, facesBlurred: false })).status).toBe(400);
    expect((await pc.post(`/vision/frame/${camId}`, { image: PIC, facesBlurred: true })).status).toBe(200); expect((await live()).status).toBe(200);
  });
  it('reports table states like any camera', async () => {
    const table = await prisma.diningTable.findFirstOrThrow({ where: { outletId: t.outletId, number: 1 } });
    expect((await pc.post('/vision/ingest', { cameraId: camId, health: 'ok', tables: { [table.id]: { occupied: true } } })).status).toBe(200);
    expect(await prisma.diningTable.findUnique({ where: { id: table.id } })).toMatchObject({ state: 'occupied', stateSource: 'camera' });
  });
  it('one restaurant’s PC cannot see or speak for another’s cameras', async () => {
    const o = client({ 'x-camera-link': (await download(other.owner)).cfg.key }), service = client({ 'x-vision-secret': 'vision-test-secret' });
    expect((await o.get('/vision/config')).body.cameras).toEqual([]);
    for (const c of [o, service]) { expect((await c.post('/vision/ingest', { cameraId: camId, health: 'ok' })).status).toBe(404); expect((await c.post(`/vision/frame/${camId}`, { image: PIC, facesBlurred: true })).status).toBe(404); expect((await c.get(`/vision/reference/${camId}`)).status).toBe(404); }
    expect((await service.get('/vision/config')).body.cameras.map((c: { id: string }) => c.id)).not.toContain(camId);
    const w = (await t.staff('waiter', 'W')).client; expect((await w.post('/cameras/link')).status).toBe(403);
  });
  it('downloading again stops the old copy', async () => {
    await download(t.owner); expect((await pc.get('/vision/config')).status).toBe(401); expect((await t.owner.get('/cameras')).body.cameras).toHaveLength(1);
  });
});
