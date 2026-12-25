import { z } from 'zod';
import { open, staff } from '../api/router';
import type { CustomerCtx, UserCtx } from '../api/access';
import { pageArgs, paged } from '../api/page';
import { servicesDown } from '../breaker';
import { subscribe } from '../bus';
import { SLOW_MS, timings } from '../metrics';
import { ctxFor } from '../ctx';
import { prisma } from '../db';
import { must } from '../errors';
import { assertCanRead, fileResponse, readFile } from '../files';
import { ANY, MANAGE } from '../roles';
import { featureSchema, parseFeatures } from '../settings';

staff('GET /audit', MANAGE, {}, async ({ ctx, query }) => {
  const { rows, next } = paged(await ctx.db.auditLog.findMany({ where: query.get('action') ? { action: { startsWith: query.get('action')! } } : {}, ...pageArgs(query) }));
  return { entries: rows, next };
});
staff('GET /files/:id', ANY, {}, async ({ ctx, params }) => {
  const f = must(await ctx.db.fileAsset.findUnique({ where: { id: params.id } }), 'File not found');
  assertCanRead(ctx, f);
  if (f.sensitive) await ctx.audit('file.view', 'FileAsset', f.id, undefined, { kind: f.kind });
  return fileResponse((await readFile(ctx, f.id)).data, f.mime, `${f.kind}-${f.id}.${f.path.split('.').pop()}`);
});

// ---------- Platform admin: administrative feature flags only ----------
open<undefined, UserCtx>('GET /platform/outlets', 'platform', {}, async () => ({
  outlets: (await prisma.outlet.findMany({ include: { organisation: true, _count: { select: { memberships: true } } }, orderBy: { createdAt: 'desc' } }))
    .map((o) => ({ id: o.id, name: o.name, organisation: o.organisation.name, city: o.city, createdAt: o.createdAt, isDemo: o.isDemo, people: o._count.memberships, features: parseFeatures(o.features) })),
}));
/** The last hour, across every server. p95: 95 of 100 requests were at least this fast. */
open<undefined, UserCtx>('GET /platform/performance', 'platform', {}, async () => ({ ...(await timings()), slowMs: SLOW_MS, down: servicesDown() }));
const flags = z.object(Object.fromEntries(Object.keys(featureSchema.shape).map((k) => [k, z.boolean().optional()])) as Record<string, z.ZodOptional<z.ZodBoolean>>);
open<typeof flags, UserCtx>('PATCH /platform/outlets/:id/features', 'platform', { body: flags }, async ({ ctx, params, body }) => {
  const c = await ctxFor(params.id);
  const next = featureSchema.parse({ ...c.features, ...body });
  await prisma.outlet.update({ where: { id: c.outletId }, data: { features: next } });
  await c.audit('platform.features', 'Outlet', c.outletId, c.features, next, { userId: ctx.user.id, name: ctx.user.name, role: 'platform' as never, staffId: null });
  return { features: next };
});

// ---------- Realtime (Server-Sent Events) ----------
function sse(req: Request, start: (send: (e: unknown) => void) => () => void): Response {
  const enc = new TextEncoder();
  let stop = () => {};
  const body = new ReadableStream({
    start(ctl) {
      const write = (s: string) => { try { ctl.enqueue(enc.encode(s)); } catch { stop(); } };
      write('retry: 1500\nevent: ready\ndata: {}\n\n');
      const off = start((e) => write(`data: ${JSON.stringify(e)}\n\n`));
      const ping = setInterval(() => write(': ping\n\n'), 15_000);
      stop = () => { clearInterval(ping); off(); };
      req.signal.addEventListener('abort', () => { stop(); try { ctl.close(); } catch { /* already closed */ } });
    },
    cancel() { stop(); },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
}
staff('GET /stream', ANY, {}, ({ ctx, req }) => sse(req, (send) => subscribe(ctx.outletId, send)));
/** Diners only hear about their own table and about menu changes. */
open<undefined, CustomerCtx>('GET /c/stream', 'customer', {}, ({ ctx, req }) =>
  sse(req, (send) => subscribe(ctx.c.outletId, (e) => { if (e.type === 'menu' || e.sessionId === ctx.session.id) send({ type: e.type }); })));
