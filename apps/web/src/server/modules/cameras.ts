import { z } from 'zod';
import type { Camera, CameraZone } from '@prisma/client';
import { addDays, localMinutes, zonedDayStart } from '@/lib/time';
import { open, staff } from '../api/router';
import type { VisionCtx } from '../api/access';
import { pageArgs, paged } from '../api/page';
import { publish } from '../bus';
import { askLink, finishJob, linkOnline, linkPackage, linkSeen, takeJob } from '../camera-link';
import { ctxFor, type Ctx } from '../ctx';
import { decrypt, encrypt, randomToken, sha256 } from '../crypto';
import { prisma } from '../db';
import { bad, conflict, must, notFound } from '../errors';
import { env } from '../env';
import { decodeDataUrl, deleteFile, fileResponse, readFile, saveFile, sniff } from '../files';
import { kv } from '../kv';
import { buildPdf } from '../pdf';
import { COMPLY, FLOOR, MANAGE } from '../roles';
import { onDaily, onMinute } from '../schedule';
import { zDataUrl, zName, zText } from '../validate';
import { vision } from '../vision-client';
import { alertWaiter, raiseAlert, resolveAlerts } from './alerts';
import { emptySessions, LIVE_ORDER, setTableState, type TableState } from './table-state';
import { createTask } from './tasks';

const F = { feature: 'cameras' as const };
export const MAX_CAMERAS = 3;
const ROLE_USES: Record<string, string[]> = { dining: ['table_occupancy', 'table_clean'], kitchen: ['people_count', 'head_cover', 'cleaning_activity'], wash: ['night_pest'] };
interface Suitability { width: number; height: number; score: number; tables: Record<string, { pixels: number; ok: boolean }>; uses: { key: string; label: string; rating: string; why: string; allowed: boolean }[] }

// ---------- Setup ----------
const zPoint = z.tuple([z.number().min(0).max(4000), z.number().min(0).max(4000)]);
const zSource = z.object({ sourceType: z.enum(['rtsp', 'http', 'file', 'demo']), source: z.string().trim().min(1).max(500) }).superRefine((v, x) => {
  const ok = v.sourceType === 'rtsp' ? /^rtsps?:\/\//.test(v.source) : v.sourceType === 'http' ? /^https?:\/\//.test(v.source) : /^[\w.-]+$/.test(v.source);
  if (!ok) x.addIssue({ code: 'custom', path: ['source'], message: v.sourceType === 'rtsp' ? 'Start with rtsp://' : v.sourceType === 'http' ? 'Start with http://' : 'Use a bundled file name' });
});
type Full = Camera & { zones: CameraZone[] };
/** What a restaurant's own PC sends is checked like any other input. */
const zProbed = z.object({
  snapshot: zDataUrl,
  report: z.looseObject({ width: z.number().int().min(1).max(4000), height: z.number().int().min(1).max(4000), score: z.number(), tables: z.record(z.string(), z.object({ pixels: z.number(), ok: z.boolean() })), uses: z.array(z.object({ key: z.string().max(40), label: z.string().max(120), rating: z.enum(['good', 'moderate', 'best_effort', 'poor', 'not_supported']), why: z.string().max(400), allowed: z.boolean() })).max(20) }),
});
const polygons = (zones: CameraZone[]) => Object.fromEntries(zones.filter((s) => s.kind === 'table' && s.tableId).map((s) => [s.tableId!, s.polygon]));
/** The link can hold a password, so only its host is ever shown. */
const show = ({ sourceEnc, ...c }: Full) => { const s = decrypt(sourceEnc); let host = s; try { host = new URL(s).host; } catch { /* a file or demo scene name */ } return { ...c, sourceLabel: host }; };
const get = async (c: Ctx, id: string): Promise<Full> => must(await c.db.camera.findUnique({ where: { id }, include: { zones: true } }), 'Camera not found');

const linkOf = (c: Ctx) => c.db.cameraLink.findFirst();
async function probe(c: Ctx, cam: { role: string; sourceType: string; source: string; viaLink?: boolean }, zones: CameraZone[]) {
  if (cam.viaLink) return zProbed.parse(await askLink(await linkOf(c), 'probe', { type: cam.sourceType, source: cam.source, role: cam.role, polygons: polygons(zones) }, 30_000)) as { snapshot: string; report: Suitability };
  return vision<{ snapshot: string; report: Suitability }>('/probe', { type: cam.sourceType, source: cam.source, role: cam.role, scope: c.outletId, polygons: polygons(zones) });
}
async function refresh(c: Ctx, cam: Full) {
  const p = await probe(c, { ...cam, source: decrypt(cam.sourceEnc) }, cam.zones);
  const f = await saveFile(c, 'camera_snapshot', p.snapshot, { sensitive: true, imagesOnly: true });
  if (cam.snapshotFileId) await deleteFile(c, cam.snapshotFileId);
  const allowed = new Set(p.report.uses.filter((u) => u.allowed).map((u) => u.key));
  await c.db.camera.update({ where: { id: cam.id }, data: { width: p.report.width, height: p.report.height, suitability: p.report as unknown as object, snapshotFileId: f.id, detections: (cam.detections as string[]).filter((k) => allowed.has(k)) } });
  c.emit({ type: 'camera' });
  return show(await get(c, cam.id));
}
staff('GET /cameras', MANAGE, F, async ({ ctx }) => ({
  max: MAX_CAMERAS, cameras: (await ctx.db.camera.findMany({ include: { zones: true }, orderBy: { createdAt: 'asc' } })).map(show),
  incidents: await ctx.db.cameraHealthIncident.findMany({ orderBy: { startedAt: 'desc' }, take: 20 }),
  link: await linkOf(ctx).then(async (l) => (l ? { computer: l.computer, lastSeenAt: l.lastSeenAt, online: await linkOnline(l) } : null)),
  hosted: env.mode === 'cloud',
}));
/** Makes the program for the restaurant's PC. Downloading again gives a new key, so an old copy stops working. */
staff('POST /cameras/link', MANAGE, { ...F, rate: { max: 20, windowSec: 600 } }, async ({ ctx }) => {
  const key = randomToken(32), zip = await linkPackage(key);
  await ctx.tx(async (c) => {
    const old = await linkOf(c);
    if (old) await c.db.cameraLink.update({ where: { id: old.id }, data: { keyHash: sha256(key), lastSeenAt: null, computer: '' } });
    else await c.db.cameraLink.create({ data: { outletId: c.outletId, keyHash: sha256(key) } });
    await c.audit(old ? 'camera.link_replaced' : 'camera.link_created', 'CameraLink', c.outletId);
  });
  ctx.emit({ type: 'camera' });
  return new Response(new Uint8Array(zip), { headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="hygieneiq-camera-link.zip"', 'cache-control': 'no-store' } });
});
staff('POST /cameras/link/discover', MANAGE, F, async ({ ctx }) => z.object({ found: z.array(z.object({ host: z.string().max(60), maker: z.string().max(80).default('') })).max(300) }).parse(await askLink(await linkOf(ctx), 'discover', {}, 45_000)));
staff('POST /cameras', MANAGE, { ...F, body: zSource.and(z.object({ name: zName(60), role: z.enum(['dining', 'kitchen', 'wash']), viaLink: z.boolean().default(false) })) }, async ({ ctx, body }) => {
  const full = async (c: Ctx) => { if ((await c.db.camera.count()) >= MAX_CAMERAS) throw conflict(`This restaurant already has ${MAX_CAMERAS} cameras, the most HygieneIQ supports. Remove one first.`, 'camera_limit'); };
  await full(ctx);
  if (body.sourceType === 'demo' && !ctx.outlet.isDemo) throw bad('Demo scenes are only for the demo restaurant');
  if (body.viaLink && !['rtsp', 'http'].includes(body.sourceType)) throw bad('The camera link reads real cameras only');
  const p = await probe(ctx, body, []);
  const f = await saveFile(ctx, 'camera_snapshot', p.snapshot, { sensitive: true, imagesOnly: true });
  const id = await ctx.tx(async (c) => {
    await full(c);
    const cam = await c.db.camera.create({ data: { outletId: c.outletId, name: body.name, role: body.role, sourceType: body.sourceType, viaLink: body.viaLink, sourceEnc: encrypt(body.source), width: p.report.width, height: p.report.height, suitability: p.report as unknown as object, snapshotFileId: f.id, detections: p.report.uses.filter((u) => u.allowed && u.rating !== 'best_effort' && ROLE_USES[body.role].includes(u.key)).map((u) => u.key) } });
    await c.audit('camera.add', 'Camera', cam.id, undefined, { name: cam.name, role: cam.role });
    return cam.id;
  });
  ctx.emit({ type: 'camera' });
  return show(await get(ctx, id));
});
staff('POST /cameras/:id/snapshot', MANAGE, F, async ({ ctx, params }) => refresh(ctx, await get(ctx, params.id)));
staff('PUT /cameras/:id/zones', MANAGE, { ...F, body: z.object({ zones: z.array(z.object({ kind: z.enum(['table', 'zone']), label: zText(60).default(''), tableId: z.string().nullish(), polygon: z.array(zPoint).min(3).max(20) })).max(40) }) }, async ({ ctx, params, body }) => {
  await get(ctx, params.id);
  await ctx.tx(async (c) => {
    const ids = body.zones.filter((s) => s.kind === 'table').map((s) => s.tableId ?? '');
    if (new Set(ids).size !== ids.length) throw bad('Each table can have only one shape');
    if ((await c.db.diningTable.count({ where: { id: { in: ids } } })) !== ids.length) throw notFound('Table not found');
    await c.db.cameraZone.deleteMany({ where: { cameraId: params.id } });
    await c.db.cameraZone.createMany({ data: body.zones.map((s) => ({ ...s, outletId: c.outletId, cameraId: params.id })) });
  });
  const cam = await refresh(ctx, await get(ctx, params.id));
  // Table detections become possible once the shapes are large enough.
  if (cam.role === 'dining') await ctx.db.camera.update({ where: { id: cam.id }, data: { detections: (cam.suitability as unknown as Suitability).uses.filter((u) => u.allowed && ROLE_USES.dining.includes(u.key)).map((u) => u.key) } });
  return show(await get(ctx, params.id));
});
staff('PUT /cameras/:id/detections', MANAGE, { ...F, body: z.object({ keys: z.array(z.string()).max(10) }) }, async ({ ctx, params, body }) => {
  const cam = await get(ctx, params.id), uses = (cam.suitability as unknown as Suitability | null)?.uses ?? [];
  for (const k of body.keys) { const u = uses.find((x) => x.key === k); if (!u?.allowed) throw bad(`${u?.label ?? k} is not reliable on this camera, so it cannot be switched on`); }
  await ctx.db.camera.update({ where: { id: cam.id }, data: { detections: body.keys } });
  await ctx.audit('camera.detections', 'Camera', cam.id, { on: cam.detections }, { on: body.keys });
  ctx.emit({ type: 'camera' });
});
staff('DELETE /cameras/:id', MANAGE, F, async ({ ctx, params }) => {
  const cam = await get(ctx, params.id);
  await ctx.tx(async (c) => { await c.db.cameraZone.deleteMany({ where: { cameraId: cam.id } }); await c.db.camera.delete({ where: { id: cam.id } }); await c.audit('camera.remove', 'Camera', cam.id, { name: cam.name }); });
  if (cam.snapshotFileId) await deleteFile(ctx, cam.snapshotFileId);
  ctx.emit({ type: 'camera' });
});
/** Notice for the wall (PRD section 13). Filled in from the restaurant's own settings. */
staff('GET /cameras/notice.pdf', MANAGE, F, async ({ ctx: c }) => fileResponse(await buildPdf((d) => {
  d.rect(30, 30, d.page.width - 60, d.page.height - 60).lineWidth(4).strokeColor('#17352b').stroke();
  d.y = 110;
  d.font('B').fontSize(44).fillColor('#17352b').text('CCTV in use', { align: 'center' }).moveDown(0.6).fillColor('black').font('R').fontSize(16);
  for (const x of ['Cameras in this restaurant help us keep tables and the kitchen clean, and keep people safe.', 'We do not use face recognition. Faces are blurred in any picture we keep for hygiene checks.', `Those pictures are deleted after ${c.settings.evidenceRetentionDays} days.`]) d.text(x, 80, d.y, { width: d.page.width - 160, align: 'center' }).moveDown(0.8);
  d.moveDown().font('B').text('Questions, or want your data removed?', { align: 'center' }).font('R').text([c.outlet.name, c.outlet.phone].filter(Boolean).join(', '), { align: 'center' });
  d.moveDown(3).fontSize(9).fillColor('#555555').text('Template. Check it with your legal adviser, and translate it for your guests and staff.', { align: 'center' });
}), 'application/pdf', 'cctv-notice.pdf', 'no-store'));
/** Latest picture, already face-blurred by the vision service. */
staff('GET /cameras/:id/live.jpg', MANAGE, F, async ({ ctx, params }) => {
  if ((await get(ctx, params.id)).viaLink) {
    // Pictures leave the restaurant only while someone is looking.
    await kv().set(watchKey(params.id), '1', 15);
    const f = await kv().get(frameKey(params.id));
    if (!f) throw notFound('No picture yet');
    return fileResponse(Buffer.from(f, 'base64'), 'image/jpeg', undefined, 'no-store');
  }
  return fileResponse(await vision<Buffer>(`/frame/${params.id}`, undefined, 5000), 'image/jpeg', undefined, 'no-store');
});

// ---------- The vision service's side ----------
const watchKey = (id: string) => `camera-watched:${id}`, frameKey = (id: string) => `camera-frame:${id}`;
/** A camera this caller may speak for. */
async function cameraFor({ link }: VisionCtx, id: string) {
  const cam = await prisma.camera.findUnique({ where: { id } });
  if (!cam || (link ? cam.outletId !== link.outletId || !cam.viaLink : cam.viaLink)) throw notFound('Camera not found');
  return cam;
}
open<undefined, VisionCtx>('GET /vision/config', 'vision', {}, async ({ ctx: { link }, req }) => {
  const cams = await prisma.camera.findMany({ where: { enabled: true, viaLink: !!link, ...(link ? { outletId: link.outletId } : {}) }, include: { zones: true } });
  const outlets = new Map((await prisma.outlet.findMany({ where: { id: { in: cams.map((c) => c.outletId) } } })).map((o) => [o.id, o]));
  const cameras = cams.filter((c) => (outlets.get(c.outletId)?.features as { cameras?: boolean })?.cameras !== false).map((c) => ({ id: c.id, scope: c.outletId, role: c.role, type: c.sourceType, source: decrypt(c.sourceEnc), fps: c.fps, detections: c.detections, polygons: polygons(c.zones), zones: c.zones.filter((s) => s.kind === 'zone').map((s) => ({ label: s.label, polygon: s.polygon })), reference: c.snapshotFileId }));
  if (!link) return { cameras };
  const fresh = !(await linkOnline(link));
  await linkSeen(link.id);
  if (fresh || !link.lastSeenAt || Date.now() - link.lastSeenAt.getTime() > 60_000) {
    await prisma.cameraLink.update({ where: { id: link.id }, data: { lastSeenAt: new Date(), computer: (req.headers.get('x-computer') ?? '').replace(/[^\w .-]/g, '').slice(0, 60) } });
    if (fresh) publish(link.outletId, { type: 'camera' });
  }
  const watched = await Promise.all(cameras.map(async (c) => ((await kv().get(watchKey(c.id))) ? [c.id] : [])));
  return { cameras, job: await takeJob(link.id), watched: watched.flat() };
});
const zFrame = z.object({ image: zDataUrl.refine((s) => s.length < 1_500_000, 'Picture is too large'), facesBlurred: z.literal(true) });
open<typeof zFrame, VisionCtx>('POST /vision/frame/:cameraId', 'vision', { body: zFrame }, async ({ ctx, params, body }) => {
  const cam = await cameraFor(ctx, params.cameraId), b = decodeDataUrl(body.image);
  if (sniff(b) !== 'image/jpeg') throw bad('Send a JPEG picture');
  await kv().set(frameKey(cam.id), b.toString('base64'), 15);
});
const zResult = z.object({ id: z.string().max(60), ok: z.boolean(), data: z.unknown().optional(), error: zText(300).optional() });
open<typeof zResult, VisionCtx>('POST /vision/job', 'vision', { body: zResult }, async ({ ctx, body: { id, ...r } }) => {
  if (!ctx.link) throw notFound();
  await finishJob(ctx.link.id, id, r.ok ? r : { ok: false, error: r.error || 'The camera could not be reached' });
});
open<undefined, VisionCtx>('GET /vision/reference/:cameraId', 'vision', {}, async ({ ctx, params }) => {
  const cam = await cameraFor(ctx, params.cameraId);
  const f = await readFile(await ctxFor(cam.outletId), must(cam.snapshotFileId));
  return fileResponse(f.data, f.file.mime);
});

/** What each camera last saw at each table. Shared between servers; if it is lost it is relearned within seconds. */
interface Seen { occupied: boolean; since: number; staffHold: boolean; wasEmpty: boolean }
const seen = {
  get: async (tableId: string) => { const v = await kv().get(`table-seen:${tableId}`); return v ? (JSON.parse(v) as Seen) : undefined; },
  set: (tableId: string, s: Seen) => kv().set(`table-seen:${tableId}`, JSON.stringify(s), 86_400),
};
/** Demo only: treat this restaurant as closed so the night camera scene can be shown in daytime. */
export const nightOverride = { get: async (outletId: string) => (await kv().get(`night:${outletId}`)) === '1', set: (outletId: string, on: boolean) => kv().set(`night:${outletId}`, on ? '1' : '0', 86_400) };

const zIngest = z.object({
  cameraId: z.string(), health: z.enum(['ok', 'offline', 'frozen', 'too_dark', 'blurred', 'blocked_or_moved']),
  tables: z.record(z.string(), z.object({ occupied: z.boolean() })).default({}),
  checks: z.array(z.object({ tableId: z.string(), items: z.boolean(), confidence: z.number().min(0).max(1), model: z.string().max(60) })).default([]),
  events: z.array(z.object({ type: z.string().max(40), label: zText(120), zone: zText(60).default(''), confidence: z.number().min(0).max(1), model: zText(80).default(''), experimental: z.boolean().default(false), evidence: zDataUrl.optional(), facesBlurred: z.boolean().default(false) })).max(10).default([]),
});
/** Tables this camera's outlet may be asked about; anything else in the message is ignored. */
async function hasUnpaidOrders(c: Ctx, tableId: string) {
  return (await c.db.tableSession.count({ where: { tableId, status: { not: 'closed' }, orders: { some: LIVE_ORDER } } })) > 0;
}
/**
 * CAM-03. The bill decides when a table is finished; the camera decides when it is empty; the vision check decides
 * when it is clean. Returns true when the table should be photographed and checked now.
 */
async function fuse(c: Ctx, tableId: string, state: TableState, occupied: boolean): Promise<boolean> {
  const now = c.now().getTime();
  const s = (await seen.get(tableId)) ?? { occupied: !occupied, since: now, staffHold: false, wasEmpty: false };
  if (s.occupied !== occupied) { s.occupied = occupied; s.since = now; if (!occupied) s.staffHold = false; }
  try { return await decide(c, tableId, state, occupied, s, now); }
  finally { await seen.set(tableId, s); }
}
async function decide(c: Ctx, tableId: string, state: TableState, occupied: boolean, s: Seen, now: number): Promise<boolean> {
  if (occupied) {
    if (s.staffHold) return false;
    if (state === 'vacant_clean') { s.wasEmpty = false; await setTableState(c, tableId, 'occupied', 'camera'); }
    // Straight after paying, the people at the table are the guests leaving. Only after it has been empty are they staff clearing it.
    else if (state === 'vacated_needs_cleaning' && s.wasEmpty) await setTableState(c, tableId, 'cleaning', 'camera');
    return false;
  }
  if (state === 'cleaning') return true;
  if (now - s.since < c.settings.vacateSeconds * 1000) return false;
  if (state === 'occupied' && !(await hasUnpaidOrders(c, tableId))) { await setTableState(c, tableId, 'vacated_needs_cleaning', 'camera'); s.wasEmpty = true; return true; }
  if (state === 'vacated_needs_cleaning') { s.wasEmpty = true; return true; }
  return false;
}
open<typeof zIngest, VisionCtx>('POST /vision/ingest', 'vision', { body: zIngest }, async ({ ctx: who, body }) => {
  const cam = await cameraFor(who, body.cameraId);
  const ctx = await ctxFor(cam.outletId);
  if (body.events.some((e) => e.evidence && !e.facesBlurred)) throw bad('Evidence must have faces blurred before it is stored');
  const files: ({ id: string } | null)[] = [];
  for (const e of body.events) files.push(e.evidence ? await saveFile(ctx, 'evidence', e.evidence, { sensitive: true, imagesOnly: true, expiresAt: ctx.inSec(ctx.settings.evidenceRetentionDays * 86_400) }) : null);
  return ctx.tx(async (c) => {
    await setHealth(c, cam, body.health);
    const on = cam.detections as string[], checkTables: string[] = [];
    if (cam.role === 'dining' && body.health === 'ok' && on.includes('table_occupancy')) {
      const rows = await c.db.diningTable.findMany({ where: { id: { in: [...Object.keys(body.tables), ...body.checks.map((k) => k.tableId)] }, active: true } });
      for (const t of rows) {
        const v = body.tables[t.id];
        if (v && (await fuse(c, t.id, t.state as TableState, v.occupied)) && on.includes('table_clean')) checkTables.push(t.id);
      }
      for (const k of body.checks) {
        const t = await c.db.diningTable.findUnique({ where: { id: k.tableId } });
        // The model takes seconds to answer. If guests or staff changed the table meanwhile, the answer is stale.
        if (!t || !['vacated_needs_cleaning', 'cleaning'].includes(t.state) || (await seen.get(t.id))?.occupied) continue;
        if (await setTableState(c, t.id, k.items ? 'vacated_needs_cleaning' : 'vacant_clean', 'vision', { confidence: k.confidence, aiState: k.items ? 'vacated_needs_cleaning' : 'vacant_clean' }) || !k.items) { if (!k.items) await resolveAlerts(c, { tableId: t.id, kind: 'needs_cleaning' }); }
        else await noteDecision(c, t.id, k.confidence);
      }
    }
    for (const [i, e] of body.events.entries()) {
      await c.db.visionEvent.create({ data: { outletId: c.outletId, cameraId: cam.id, type: e.type, label: e.label, zone: e.zone, confidence: e.confidence, model: e.model, experimental: e.experimental, evidenceFileId: files[i]?.id, createdAt: c.now(), ...(e.type === 'cleaning_activity' ? { status: 'observed' } : {}) } });
      if (e.type === 'night_pest') await raiseAlert(c, { kind: 'camera_event', title: `${cam.name}: ${e.label}. Please review.`, targetRole: 'manager', priority: 'high' });
    }
    if (body.events.length) c.emit({ type: 'camera' });
    const min = localMinutes(c.now(), c.tz), { openMin, closeMin } = c.settings;
    const isOpen = closeMin > openMin ? min >= openMin && min < closeMin : min >= openMin || min < closeMin;
    return { checkTables, closed: !isOpen || (await nightOverride.get(c.outletId)), cleaningWindow: (min - closeMin + 1440) % 1440 < 90 || (closeMin - min + 1440) % 1440 < 30, detections: on };
  });
});
/** The first "still dirty" answer after a table empties is counted once, so accuracy has a fair denominator. */
async function noteDecision(c: Ctx, tableId: string, confidence: number) {
  const t = await c.db.diningTable.findUniqueOrThrow({ where: { id: tableId } });
  if (await c.db.tableStateChange.findFirst({ where: { tableId, source: 'vision', createdAt: { gte: t.stateSince } } })) return;
  await c.db.tableStateChange.create({ data: { outletId: c.outletId, tableId, fromState: t.state, toState: t.state, source: 'vision', confidence, aiState: t.state, createdAt: c.now() } });
}

// ---------- Health ----------
const PROBLEM: Record<string, string> = { offline: 'is offline', frozen: 'picture is frozen', too_dark: 'is too dark to use', blurred: 'is blurred. Clean the lens or refocus', blocked_or_moved: 'is blocked or has been moved' };
async function setHealth(c: Ctx, cam: Camera, health: string) {
  await c.db.camera.update({ where: { id: cam.id }, data: { health, ...(health === 'offline' ? {} : { lastSeenAt: new Date() }) } });
  if (cam.health === health) return;
  await c.db.cameraHealthIncident.updateMany({ where: { cameraId: cam.id, endedAt: null }, data: { endedAt: c.now() } });
  if (health !== 'ok') {
    await c.db.cameraHealthIncident.create({ data: { outletId: c.outletId, cameraId: cam.id, kind: health, detail: PROBLEM[health], startedAt: c.now() } });
    await raiseAlert(c, { kind: 'camera_health', title: `Camera "${cam.name}" ${PROBLEM[health]}`, targetRole: 'manager' });
  } else await resolveAlerts(c, { kind: 'camera_health', title: { startsWith: `Camera "${cam.name}"` } });
  c.emit({ type: 'camera' });
}

// ---------- Table map: staff have the last word ----------
staff('POST /tables/:id/state', FLOOR, { body: z.object({ state: z.enum(['vacant_clean', 'occupied', 'vacated_needs_cleaning', 'cleaning']) }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const t = must(await c.db.diningTable.findUnique({ where: { id: params.id } }), 'Table not found');
  if (body.state !== 'occupied' && (await hasUnpaidOrders(c, t.id))) throw conflict('This table still has an unpaid bill');
  const ai = await c.db.tableStateChange.findFirst({ where: { tableId: t.id, source: { in: ['camera', 'vision'] }, createdAt: { gte: t.stateSince } }, orderBy: { createdAt: 'desc' } });
  // Moving a table along its normal path is routine; contradicting what the camera last said is an override.
  const against = ai && ai.toState === t.state && !(body.state === 'cleaning') && body.state !== t.state;
  await setTableState(c, t.id, body.state, 'staff', { isOverride: !!against, aiState: ai?.toState });
  const s = await seen.get(t.id);
  if (s) await seen.set(t.id, { ...s, staffHold: true, wasEmpty: false });
  if (body.state === 'vacant_clean') {
    await resolveAlerts(c, { tableId: t.id, kind: { in: ['needs_cleaning', 'seated_no_order'] } });
    // A scan that never became an order should not keep the table busy.
    const ended = await c.db.tableSession.findMany({ where: emptySessions(t.id), select: { id: true } });
    for (const { id } of ended) { await c.db.tableSession.update({ where: { id }, data: { status: 'closed', closedAt: c.now() } }); await resolveAlerts(c, { sessionId: id }); c.emit({ type: 'session', sessionId: id }); }
  }
}));
staff('GET /cameras/accuracy', MANAGE, F, async ({ ctx }) => {
  const rows = await ctx.db.tableStateChange.findMany({ where: { createdAt: { gte: zonedDayStart(addDays(ctx.today(), -29), ctx.tz) } } });
  const rate = (decisions: number, overrides: number) => ({ decisions, overrides, accuracy: decisions ? Math.max(0, 1 - overrides / decisions) : null });
  const over = rows.filter((r) => r.isOverride);
  return { days: 30, occupancy: rate(rows.filter((r) => r.source === 'camera').length, over.filter((r) => r.aiState === 'occupied' || r.toState === 'occupied').length), cleaning: rate(rows.filter((r) => r.source === 'vision').length, over.filter((r) => r.aiState !== 'occupied' && r.toState !== 'occupied').length) };
});

/** CAM-06 and offline cameras. Each alert is raised once per wait. */
export async function tableTimers(ctx: Ctx) {
  await ctx.tx(async (c) => {
    const old = (min: number) => ({ lte: c.inSec(-min * 60) });
    const once = async (tableId: string, kind: string, since: Date) => !(await c.db.alert.findFirst({ where: { tableId, kind, createdAt: { gte: since } } }));
    for (const t of await c.db.diningTable.findMany({ where: { active: true, state: 'occupied', stateSince: old(c.settings.seatedNoOrderMin) } }))
      if (!(await hasUnpaidOrders(c, t.id)) && (await once(t.id, 'seated_no_order', t.stateSince))) await alertWaiter(c, { kind: 'seated_no_order', title: `Table ${t.number} seated, no order yet`, tableId: t.id, tableNumber: t.number });
    for (const t of await c.db.diningTable.findMany({ where: { active: true, state: 'vacated_needs_cleaning', stateSince: old(c.settings.needsCleaningAlertMin) } }))
      if (await once(t.id, 'needs_cleaning', t.stateSince)) await alertWaiter(c, { kind: 'needs_cleaning', title: `Table ${t.number} has waited ${c.settings.needsCleaningAlertMin} minutes to be cleaned`, tableId: t.id, tableNumber: t.number, ringing: false });
    if (c.features.cameras) for (const cam of await c.db.camera.findMany({ where: { enabled: true, health: { not: 'offline' }, lastSeenAt: { lt: new Date(Date.now() - 60_000) } } })) await setHealth(c, cam, 'offline');
  });
}
onMinute(tableTimers);
/** Seeded or imported cameras have no reference picture yet; take one as soon as the vision service answers. */
onMinute(async (c) => {
  if (!c.features.cameras) return;
  for (const cam of await c.db.camera.findMany({ where: { enabled: true, snapshotFileId: null }, include: { zones: true } })) await refresh(c, cam).catch(() => undefined);
});

// ---------- Events ----------
staff('GET /vision-events', COMPLY, F, async ({ ctx, query }) => {
  const status = query.get('status');
  const cams = await ctx.db.camera.findMany({ select: { id: true, name: true } });
  const { rows, next } = paged(await ctx.db.visionEvent.findMany({ where: status ? { status } : { status: { not: 'observed' } }, ...pageArgs(query, 20) }), 20);
  return { next, events: rows.map((e) => ({ ...e, cameraName: cams.find((c) => c.id === e.cameraId)?.name ?? 'Removed camera' })) };
});
staff('POST /vision-events/:id/review', COMPLY, { ...F, body: z.object({ status: z.enum(['confirmed', 'dismissed', 'inconclusive']), note: zText(500).default('') }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const r = await c.db.visionEvent.updateMany({ where: { id: params.id, status: 'needs_review' }, data: { status: body.status, reviewNote: body.note, reviewedBy: c.actor!.name, reviewedAt: c.now() } });
  const e = must(await c.db.visionEvent.findUnique({ where: { id: params.id } }), 'Event not found');
  if (!r.count) throw conflict('This event was already reviewed');
  if (body.status === 'confirmed') await createTask(c, { title: e.type === 'night_pest' ? 'Pest seen on camera: inspect and call pest control' : `Follow up: ${e.label}`, detail: [e.zone, body.note].filter(Boolean).join('. '), source: 'camera', sourceId: e.id, severity: e.type === 'night_pest' ? 'high' : 'medium' });
  await c.audit('vision.review', 'VisionEvent', e.id, { status: 'needs_review' }, { status: body.status, note: body.note });
  c.emit({ type: 'camera' });
}));
export async function purgeEvidence(c: Ctx) {
  for (const f of await c.db.fileAsset.findMany({ where: { expiresAt: { lte: c.now() } } })) {
    await deleteFile(c, f.id);
    await c.db.visionEvent.updateMany({ where: { evidenceFileId: f.id }, data: { evidenceFileId: null } });
  }
}
onDaily('evidence-retention', 3, purgeEvidence);
/** CAM-14: compare what the kitchen camera saw after closing with the closing clean that was expected. */
onDaily('cleaning-check', 5, async (c) => {
  for (const cam of await c.db.camera.findMany({ where: { enabled: true, role: 'kitchen', health: 'ok' } })) {
    if (!(cam.detections as string[]).includes('cleaning_activity')) continue;
    if (await c.db.visionEvent.count({ where: { cameraId: cam.id, type: 'cleaning_activity', createdAt: { gte: c.inSec(-14 * 3600) } } })) continue;
    await c.db.visionEvent.create({ data: { outletId: c.outletId, cameraId: cam.id, type: 'cleaning_missed', label: 'No cleaning activity seen after closing', confidence: 0.5, model: 'yolox-nano + rules', experimental: true, createdAt: c.now() } });
    c.emit({ type: 'camera' });
  }
});
