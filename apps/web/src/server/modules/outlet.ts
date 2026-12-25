import QRCode from 'qrcode';
import { z } from 'zod';
import type { DiningTable, Outlet } from '@prisma/client';
import { staff } from '../api/router';
import { ctxFor, type Ctx } from '../ctx';
import { hmac, safeEqual } from '../crypto';
import { env } from '../env';
import { bad, conflict, must } from '../errors';
import { fileResponse } from '../files';
import { buildPdf } from '../pdf';
import { ANY, FLOOR, MANAGE } from '../roles';
import { settingsSchema } from '../settings';
import { zFssai, zGstin, zName, zText } from '../validate';

// ---------- Signed table links ----------
/** outletId.tableId.version.signature. The secret is per outlet, so exported tenants keep their printed QR codes. */
export function tableToken(outlet: Pick<Outlet, 'id' | 'qrSecret'>, t: Pick<DiningTable, 'id' | 'tokenVersion'>): string {
  const body = `${outlet.id}.${t.id}.${t.tokenVersion}`;
  return `${body}.${hmac(outlet.qrSecret, body).slice(0, 24)}`;
}
export async function tableFromToken(token: string): Promise<{ c: Ctx; table: DiningTable }> {
  const invalid = bad('Invalid table link', 'bad_table_link');
  const [outletId, tableId, version, sig, extra] = token.split('.');
  if (!sig || extra !== undefined) throw invalid;
  const c = await ctxFor(outletId).catch(() => { throw invalid; });
  if (!safeEqual(sig, hmac(c.outlet.qrSecret, `${outletId}.${tableId}.${version}`).slice(0, 24))) throw invalid;
  const table = await c.db.diningTable.findUnique({ where: { id: tableId } });
  if (!table?.active || String(table.tokenVersion) !== version) throw invalid;
  return { c, table };
}
export const baseUrl = () => (env.mode === 'onprem' && env.lanUrl) || env.publicUrl;
export const tableUrl = (o: Outlet, t: DiningTable) => `${baseUrl()}/t/${tableToken(o, t)}`;

// ---------- Setup and settings ----------
const details = z.object({
  name: zName(), address: zText(300), city: zText(80), state: zText(80), stateCode: zText(4), phone: zText(20),
  gstin: zGstin, fssaiNo: zFssai, upiVpa: zText(100), googleReviewUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ })]),
}).partial();

staff('POST /outlet/setup', MANAGE, {
  body: details.required({ name: true }).extend({
    settings: settingsSchema.partial().optional(),
    areas: z.array(z.object({ name: zName(60), tables: z.number().int().min(0).max(100), seats: z.number().int().min(1).max(30).default(4) })).min(1).max(20),
  }),
}, async ({ ctx, body }) => ctx.tx(async (c) => {
  const { areas, settings, ...d } = body;
  await c.db.outlet.update({ where: { id: c.outletId }, data: { ...d, setupComplete: true, settings: settingsSchema.parse({ ...c.settings, ...settings }) } });
  let n = (await c.db.diningTable.aggregate({ _max: { number: true } }))._max.number ?? 0;
  let sort = await c.db.area.count();
  for (const a of areas) {
    const area = await c.db.area.create({ data: { outletId: c.outletId, name: a.name, sort: sort++ } });
    if (a.tables) await c.db.diningTable.createMany({ data: Array.from({ length: a.tables }, () => ({ outletId: c.outletId, areaId: area.id, number: ++n, seats: a.seats })) });
  }
  await c.audit('outlet.setup', 'Outlet', c.outletId, undefined, { name: d.name, tables: n });
  c.emit({ type: 'table' });
  return { ok: true, tables: n };
}));

staff('GET /outlet/settings', MANAGE, {}, ({ ctx: { outlet: o, settings, features } }) => ({
  name: o.name, address: o.address, city: o.city, state: o.state, stateCode: o.stateCode, phone: o.phone, gstin: o.gstin, fssaiNo: o.fssaiNo,
  upiVpa: o.upiVpa, googleReviewUrl: o.googleReviewUrl, settings, features, mode: env.mode,
}));
staff('PATCH /outlet/settings', MANAGE, { body: details.extend({ settings: z.record(z.string(), z.unknown()).optional() }) }, async ({ ctx, body }) => {
  const { settings, ...d } = body;
  const next = settingsSchema.parse({ ...ctx.settings, ...settings });
  await ctx.tx(async (c) => {
    await c.db.outlet.update({ where: { id: c.outletId }, data: { ...d, settings: next } });
    const changed = Object.keys(settings ?? {}) as (keyof typeof next)[];
    await c.audit('outlet.settings', 'Outlet', c.outletId, Object.fromEntries(changed.map((k) => [k, c.settings[k]])), { ...d, ...Object.fromEntries(changed.map((k) => [k, next[k]])) });
  });
});

// ---------- Areas and tables ----------
staff('GET /tables', FLOOR, {}, async ({ ctx }) => {
  const [areas, tables] = await Promise.all([
    ctx.db.area.findMany({ orderBy: { sort: 'asc' } }),
    ctx.db.diningTable.findMany({ where: { active: true }, orderBy: { number: 'asc' } }),
  ]);
  return { areas, tables: tables.map((t) => ({ ...t, qrToken: tableToken(ctx.outlet, t), qrUrl: tableUrl(ctx.outlet, t) })) };
});
staff('POST /areas', MANAGE, { body: z.object({ name: zName(60) }) }, async ({ ctx, body }) =>
  ctx.db.area.create({ data: { outletId: ctx.outletId, name: body.name, sort: await ctx.db.area.count() } }));
staff('PATCH /areas/:id', MANAGE, { body: z.object({ name: zName(60) }) }, ({ ctx, params, body }) => ctx.db.area.update({ where: { id: params.id }, data: body }));
staff('POST /tables', MANAGE, { body: z.object({ areaId: z.string(), number: z.number().int().min(1).max(999).optional(), seats: z.number().int().min(1).max(30).default(4) }) }, async ({ ctx, body }) => {
  must(await ctx.db.area.findUnique({ where: { id: body.areaId } }), 'Area not found');
  const number = body.number ?? ((await ctx.db.diningTable.aggregate({ _max: { number: true } }))._max.number ?? 0) + 1;
  const old = await ctx.db.diningTable.findFirst({ where: { number } });
  if (old?.active) throw conflict(`Table ${number} already exists`);
  const t = old
    ? await ctx.db.diningTable.update({ where: { id: old.id }, data: { active: true, areaId: body.areaId, seats: body.seats, tokenVersion: { increment: 1 }, state: 'vacant_clean' } })
    : await ctx.db.diningTable.create({ data: { outletId: ctx.outletId, areaId: body.areaId, number, seats: body.seats } });
  ctx.emit({ type: 'table' });
  return t;
});
staff('PATCH /tables/:id', MANAGE, { body: z.object({ seats: z.number().int().min(1).max(30).optional(), areaId: z.string().optional(), active: z.boolean().optional() }) }, async ({ ctx, params, body }) => {
  if (body.areaId) must(await ctx.db.area.findUnique({ where: { id: body.areaId } }), 'Area not found');
  if (body.active === false && (await ctx.db.tableSession.count({ where: { tableId: params.id, status: { not: 'closed' } } }))) throw conflict('This table has an open bill. Close it first.');
  const t = await ctx.db.diningTable.update({ where: { id: params.id }, data: body });
  ctx.emit({ type: 'table' });
  return t;
});
staff('POST /tables/:id/rotate-qr', MANAGE, {}, async ({ ctx, params }) => {
  const t = await ctx.db.diningTable.update({ where: { id: params.id }, data: { tokenVersion: { increment: 1 } } });
  await ctx.audit('table.rotate_qr', 'DiningTable', t.id, undefined, { number: t.number });
  return { qrToken: tableToken(ctx.outlet, t), qrUrl: tableUrl(ctx.outlet, t) };
});

export async function qrSheetPdf(c: Ctx): Promise<Buffer> {
  const tables = await c.db.diningTable.findMany({ where: { active: true }, include: { area: true }, orderBy: { number: 'asc' } });
  const codes = await Promise.all(tables.map((t) => QRCode.toBuffer(tableUrl(c.outlet, t), { width: 480, margin: 1, errorCorrectionLevel: 'M' })));
  return buildPdf((d) => {
    const w = 240, h = 235;
    tables.forEach((t, i) => {
      const slot = i % 6;
      if (i && slot === 0) d.addPage();
      const x = 50 + (slot % 2) * (w + 15), y = 45 + Math.floor(slot / 2) * (h + 10);
      d.roundedRect(x, y, w, h, 8).lineWidth(1).strokeColor('#17352b').stroke();
      d.font('B').fontSize(18).fillColor('#17352b').text(`Table ${t.number}`, x, y + 10, { width: w, align: 'center' });
      d.image(codes[i], x + (w - 150) / 2, y + 36, { width: 150 });
      d.font('R').fontSize(9).fillColor('#333333').text('Scan to see the menu and order', x, y + 192, { width: w, align: 'center' });
      d.fontSize(8).fillColor('#777777').text(`${c.outlet.name} · ${t.area.name}`, x, y + 208, { width: w, align: 'center' });
    });
  });
}
staff('GET /tables/qr.pdf', MANAGE, {}, async ({ ctx }) => fileResponse(await qrSheetPdf(ctx), 'application/pdf', 'table-qr-codes.pdf', 'no-store'));
staff('GET /tables/:id/qr.png', FLOOR, {}, async ({ ctx, params }) => {
  const t = must(await ctx.db.diningTable.findUnique({ where: { id: params.id } }));
  return fileResponse(await QRCode.toBuffer(tableUrl(ctx.outlet, t), { width: 480, margin: 1 }), 'image/png', undefined, 'no-store');
});
staff('GET /outlet', ANY, {}, ({ ctx: { outlet: o, settings } }) => ({ name: o.name, timezone: o.timezone, now: new Date(Date.now() + o.clockOffsetMs), kdsSlaMin: settings.kdsSlaMin, ackTimeoutSec: settings.ackTimeoutSec }));

