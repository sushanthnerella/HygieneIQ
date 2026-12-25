import { z } from 'zod';
import { localMinutes } from '@/lib/time';
import { open, staff } from '../api/router';
import type { Ctx } from '../ctx';
import { ctxFor } from '../ctx';
import { menuVersionKey } from '../bus';
import { prisma } from '../db';
import { conflict, forbidden, must, notFound } from '../errors';
import { fileResponse, readFile, saveFile, toJpeg, toWebp } from '../files';
import { kv } from '../kv';
import { log } from '../log';
import { CASH, FLOOR, MANAGE } from '../roles';
import { zDataUrl, zName, zPaise, zText } from '../validate';
import { tableFromToken } from './outlet';

export const ALLERGENS = ['milk', 'gluten', 'nuts', 'egg', 'soy', 'fish', 'shellfish', 'sesame', 'mustard'] as const;
const itemBody = z.object({
  categoryId: z.string(), name: zName(120), nameHi: zText(120), nameTe: zText(120),
  descEn: zText(600), descHi: zText(600), descTe: zText(600),
  pricePaise: zPaise, gstBp: z.number().int().min(0).max(4000), hsn: zText(10),
  diet: z.enum(['veg', 'nonveg', 'egg']), allergens: z.array(z.enum(ALLERGENS)), tags: z.array(zText(30)).max(10),
  menuPeriods: z.array(zText(30)).max(6), spiceLevel: z.number().int().min(0).max(3), available: z.boolean(), art: zText(20),
  variants: z.array(z.object({ id: z.string().optional(), name: zName(40), pricePaise: zPaise, recipeMult: z.number().min(0.1).max(10).optional() })).max(8),
  addOns: z.array(z.object({ id: z.string().optional(), name: zName(40), pricePaise: zPaise })).max(20),
});
const full = { variants: { orderBy: { sort: 'asc' as const } }, addOns: true };
const strs = (v: unknown) => (v ?? []) as string[];

/** Pairs each submitted size or add-on with the saved one it replaces: by ID, else by name. Carts and orders point at these IDs. */
function pairUp<N extends { id?: string; name: string }, O extends { id: string; name: string }>(next: N[], old: O[]) {
  const left = new Set(old), take = (f: (o: O) => boolean) => { const o = [...left].find(f); if (o) left.delete(o); return o; };
  const byId = next.map((n) => (n.id ? take((o) => o.id === n.id) : undefined));
  return { rows: next.map((n, i) => ({ next: n, old: byId[i] ?? take((o) => o.name.toLowerCase() === n.name.toLowerCase()) })), removed: [...left].map((o) => o.id) };
}
async function saveItem(c: Ctx, id: string | null, body: Partial<z.infer<typeof itemBody>>) {
  const { variants, addOns, ...d } = body;
  if (d.categoryId) must(await c.db.category.findUnique({ where: { id: d.categoryId } }), 'Category not found');
  const before = id ? must(await c.db.menuItem.findUnique({ where: { id }, include: full }), 'Item not found') : null;
  const item = id
    ? await c.db.menuItem.update({ where: { id }, data: d })
    : await c.db.menuItem.create({ data: { allergens: [], tags: [], menuPeriods: [], gstBp: c.settings.defaultGstBp, ...d, outletId: c.outletId, categoryId: d.categoryId!, name: d.name!, pricePaise: d.pricePaise! } });
  if (variants) {
    const { rows, removed } = pairUp(variants, before?.variants ?? []);
    await c.db.variant.deleteMany({ where: { id: { in: removed } } });
    for (const [sort, { next: { id: _, ...v }, old }] of rows.entries()) {
      if (old) await c.db.variant.update({ where: { id: old.id }, data: { ...v, sort } });
      else await c.db.variant.create({ data: { ...v, sort, itemId: item.id, outletId: c.outletId } });
    }
  }
  if (addOns) {
    const { rows, removed } = pairUp(addOns, before?.addOns ?? []);
    await c.db.addOn.deleteMany({ where: { id: { in: removed } } });
    for (const { next: { id: _, ...v }, old } of rows) {
      if (old) await c.db.addOn.update({ where: { id: old.id }, data: v });
      else await c.db.addOn.create({ data: { ...v, itemId: item.id, outletId: c.outletId } });
    }
  }
  const after = await c.db.menuItem.findUniqueOrThrow({ where: { id: item.id }, include: full });
  if (before) {
    const price = (x: typeof after) => ({ pricePaise: x.pricePaise, variants: x.variants.map((v) => [v.name, v.pricePaise]), addOns: x.addOns.map((v) => [v.name, v.pricePaise]) });
    const [b, a] = [price(before), price(after)];
    if (JSON.stringify(b) !== JSON.stringify(a)) await c.audit('menu.price_change', 'MenuItem', item.id, { name: before.name, ...b }, { name: after.name, ...a });
    if (before.gstBp !== after.gstBp) await c.audit('menu.gst_change', 'MenuItem', item.id, { gstBp: before.gstBp }, { gstBp: after.gstBp });
  }
  c.emit({ type: 'menu' });
  return after;
}

staff('GET /menu', FLOOR, {}, async ({ ctx }) => ({
  categories: await ctx.db.category.findMany({
    orderBy: { sort: 'asc' },
    include: { items: { where: { archived: false }, orderBy: { createdAt: 'asc' }, include: { ...full, recipe: { include: { ingredient: true } } } } },
  }),
}));
const cat = z.object({ name: zName(60), nameHi: zText(60).optional(), nameTe: zText(60).optional(), sort: z.number().int().optional() });
staff('POST /menu/categories', MANAGE, { body: cat }, async ({ ctx, body }) => {
  const r = await ctx.db.category.create({ data: { sort: await ctx.db.category.count(), ...body, outletId: ctx.outletId } });
  ctx.emit({ type: 'menu' });
  return r;
});
staff('PATCH /menu/categories/:id', MANAGE, { body: cat.partial() }, async ({ ctx, params, body }) => {
  const r = await ctx.db.category.update({ where: { id: params.id }, data: body });
  ctx.emit({ type: 'menu' });
  return r;
});
staff('DELETE /menu/categories/:id', MANAGE, {}, async ({ ctx, params }) => {
  if (await ctx.db.menuItem.count({ where: { categoryId: params.id } })) throw conflict('Move or archive the items in this category first');
  await ctx.db.category.delete({ where: { id: params.id } });
  ctx.emit({ type: 'menu' });
});
staff('POST /menu/items', MANAGE, { body: itemBody.partial().required({ categoryId: true, name: true, pricePaise: true }) }, ({ ctx, body }) => ctx.tx((c) => saveItem(c, null, body)));
staff('PATCH /menu/items/:id', CASH, { body: itemBody.partial() }, ({ ctx, params, body }) => {
  if (ctx.actor!.role === 'cashier' && Object.keys(body).some((k) => k !== 'available')) throw forbidden('Cashiers can only mark dishes sold out or available');
  return ctx.tx((c) => saveItem(c, params.id, body));
});
staff('DELETE /menu/items/:id', MANAGE, {}, async ({ ctx, params }) => {
  await ctx.db.menuItem.update({ where: { id: params.id }, data: { archived: true, available: false } });
  await ctx.audit('menu.archive', 'MenuItem', params.id);
  ctx.emit({ type: 'menu' });
});
staff('POST /menu/items/:id/photo', MANAGE, { body: z.object({ dataUrl: zDataUrl }) }, async ({ ctx, params, body }) => {
  must(await ctx.db.menuItem.findUnique({ where: { id: params.id } }), 'Item not found');
  const f = await saveFile(ctx, 'menu_photo', await toWebp(body.dataUrl), { imagesOnly: true });
  await ctx.db.menuItem.update({ where: { id: params.id }, data: { photoFileId: f.id } });
  ctx.emit({ type: 'menu' });
  return { fileId: f.id };
});

/** MENU-03: dishes with no meal period are always served. */
export function servedNow(c: Ctx, item: { menuPeriods: unknown }) {
  const min = localMinutes(c.now(), c.tz), now = c.settings.mealPeriods.filter((p) => min >= p.startMin && min < p.endMin).map((p) => p.key);
  return !strs(item.menuPeriods).length || strs(item.menuPeriods).some((p) => now.includes(p));
}
const loadMenu = (c: Ctx) => c.db.category.findMany({ orderBy: { sort: 'asc' }, include: { items: { where: { archived: false }, orderBy: { createdAt: 'asc' }, include: full } } });
/**
 * Every guest who scans asks for the same menu, so it is kept for a minute. The key holds a version that goes up on every menu change
 * (see bus.ts), so a dish marked sold out disappears at once. What is served at this hour is decided afterwards, and prices are always
 * read from the database when an order is placed.
 */
async function wholeMenu(c: Ctx): Promise<Awaited<ReturnType<typeof loadMenu>>> {
  try {
    const key = `menu:${c.outletId}:${(await kv().get(menuVersionKey(c.outletId))) ?? 0}`, hit = await kv().get(key);
    if (hit) return JSON.parse(hit) as Awaited<ReturnType<typeof loadMenu>>;
    const m = await loadMenu(c);
    await kv().set(key, JSON.stringify(m), 60);
    return m;
  } catch (err) { log.warn('menu cache is off', { err }); return loadMenu(c); }
}
/** The menu a diner sees right now: current meal period only, sold-out items flagged. */
export async function publicMenu(c: Ctx) {
  const cats = await wholeMenu(c);
  return cats.map((k) => ({
    id: k.id, name: k.name, nameHi: k.nameHi, nameTe: k.nameTe,
    items: k.items.filter((i) => servedNow(c, i)).map((i) => ({
      id: i.id, name: i.name, nameHi: i.nameHi, nameTe: i.nameTe, descEn: i.descEn, descHi: i.descHi, descTe: i.descTe,
      pricePaise: i.pricePaise, gstBp: i.gstBp, diet: i.diet, allergens: strs(i.allergens), spiceLevel: i.spiceLevel, art: i.art, photoFileId: i.photoFileId, soldOut: !i.available,
      variants: i.variants.map(({ id, name, pricePaise }) => ({ id, name, pricePaise })), addOns: i.addOns.map(({ id, name, pricePaise }) => ({ id, name, pricePaise })),
    })),
  })).filter((k) => k.items.length);
}
open('GET /public/menu/:token', 'public', { rate: { max: 300, windowSec: 60 } }, async ({ params }) => {
  const { c, table } = await tableFromToken(params.token);
  return { outlet: { name: c.outlet.name }, table: { number: table.number }, categories: await publicMenu(c) };
});
/** Menu photos are the only files anyone can fetch without signing in. */
open('GET /public/photo/:id', 'public', {}, async ({ params, query }) => {
  const f = await prisma.fileAsset.findUnique({ where: { id: params.id } });
  if (f?.kind !== 'menu_photo') throw notFound();
  const { data } = await readFile(await ctxFor(f.outletId), f.id), keep = 'public, max-age=86400, immutable';
  // Instagram accepts only JPEG.
  return query.get('as') === 'jpg' ? fileResponse(await toJpeg(data), 'image/jpeg', undefined, keep) : fileResponse(data, f.mime, undefined, keep);
});
