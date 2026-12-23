import { z } from 'zod';
import { localMinutes } from '@/lib/time';
import { open, staff } from '../api/router';
import type { Ctx } from '../ctx';
import { ctxFor } from '../ctx';
import { prisma } from '../db';
import { conflict, forbidden, must, notFound } from '../errors';
import { fileResponse, readFile, saveFile } from '../files';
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
  variants: z.array(z.object({ name: zName(40), pricePaise: zPaise, recipeMult: z.number().min(0.1).max(10).default(1) })).max(8),
  addOns: z.array(z.object({ name: zName(40), pricePaise: zPaise })).max(20),
});
const full = { variants: { orderBy: { sort: 'asc' as const } }, addOns: true };
const strs = (v: unknown) => (v ?? []) as string[];

async function saveItem(c: Ctx, id: string | null, body: Partial<z.infer<typeof itemBody>>) {
  const { variants, addOns, ...d } = body;
  if (d.categoryId) must(await c.db.category.findUnique({ where: { id: d.categoryId } }), 'Category not found');
  const before = id ? must(await c.db.menuItem.findUnique({ where: { id }, include: full }), 'Item not found') : null;
  const item = id
    ? await c.db.menuItem.update({ where: { id }, data: d })
    : await c.db.menuItem.create({ data: { allergens: [], tags: [], menuPeriods: [], gstBp: c.settings.defaultGstBp, ...d, outletId: c.outletId, categoryId: d.categoryId!, name: d.name!, pricePaise: d.pricePaise! } });
  if (variants) {
    await c.db.variant.deleteMany({ where: { itemId: item.id } });
    await c.db.variant.createMany({ data: variants.map((v, sort) => ({ ...v, sort, itemId: item.id, outletId: c.outletId })) });
  }
  if (addOns) {
    await c.db.addOn.deleteMany({ where: { itemId: item.id } });
    await c.db.addOn.createMany({ data: addOns.map((v) => ({ ...v, itemId: item.id, outletId: c.outletId })) });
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
  const f = await saveFile(ctx, 'menu_photo', body.dataUrl, { imagesOnly: true });
  await ctx.db.menuItem.update({ where: { id: params.id }, data: { photoFileId: f.id } });
  ctx.emit({ type: 'menu' });
  return { fileId: f.id };
});

/** The menu a diner sees right now: current meal period only, sold-out items flagged. */
export async function publicMenu(c: Ctx) {
  const min = localMinutes(c.now(), c.tz);
  const nowPeriods = c.settings.mealPeriods.filter((p) => min >= p.startMin && min < p.endMin).map((p) => p.key);
  const cats = await c.db.category.findMany({
    orderBy: { sort: 'asc' }, include: { items: { where: { archived: false }, orderBy: { createdAt: 'asc' }, include: full } },
  });
  return cats.map((k) => ({
    id: k.id, name: k.name, nameHi: k.nameHi, nameTe: k.nameTe,
    items: k.items.filter((i) => !strs(i.menuPeriods).length || strs(i.menuPeriods).some((p) => nowPeriods.includes(p))).map((i) => ({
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
open('GET /public/photo/:id', 'public', {}, async ({ params }) => {
  const f = await prisma.fileAsset.findUnique({ where: { id: params.id } });
  if (f?.kind !== 'menu_photo') throw notFound();
  return fileResponse((await readFile(await ctxFor(f.outletId), f.id)).data, f.mime, undefined, 'public, max-age=86400, immutable');
});
