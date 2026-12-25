import { z } from 'zod';
import type { Ingredient, StockBatch } from '@prisma/client';
import { addDays, daysBetween, formatDay, zonedDayStart } from '@/lib/time';
import { readLabel } from '../ai/ocr';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { bad, conflict, must, notFound } from '../errors';
import { decodeDataUrl, saveFile, sniff } from '../files';
import { sendMessage } from '../messaging';
import { KITCHEN, MANAGE } from '../roles';
import { onDaily } from '../schedule';
import { zDataUrl, zDay, zName, zText } from '../validate';
import { raiseAlert } from './alerts';
import { managerContacts } from './compliance';
import { hooks } from './orders';

const UNITS = ['g', 'ml', 'pcs'] as const;
const F = { feature: 'inventory' as const };
const qty = z.number().positive().max(10_000_000);
export const WASTE_REASONS = ['expired', 'spoiled', 'returned', 'spilled', 'other'] as const;

/** Batches that can still be used, soonest expiry first; batches without a date go last. */
const usable = (today: string) => (b: StockBatch) => b.qtyLeft > 0 && (!b.expiresOn || b.expiresOn >= today);
const fefo = (a: StockBatch, b: StockBatch) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999') || a.receivedAt.getTime() - b.receivedAt.getTime();

export async function deduct(c: Ctx, ing: Ingredient, need: number, orderId: string) {
  const batches = (await c.db.stockBatch.findMany({ where: { ingredientId: ing.id, qtyLeft: { gt: 0 } } })).filter(usable(c.today())).sort(fefo);
  let left = need;
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(b.qtyLeft, left);
    left -= take;
    await c.db.stockBatch.update({ where: { id: b.id }, data: { qtyLeft: { decrement: take } } });
    await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId: ing.id, batchId: b.id, type: 'out', qty: take, reason: 'order', costPaise: take * (b.costPaise || ing.costPaise), orderId, createdAt: c.now() } });
  }
  // The kitchen had it even if the records did not: note the gap, never block the order.
  if (left > 0.0001) await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId: ing.id, type: 'short', qty: left, reason: 'not enough recorded stock', orderId, createdAt: c.now() } });
}
/** Ingredient quantities these dishes use, by their recipes. */
async function needsOf(c: Ctx, items: { menuItemId: string; variantId: string | null; qty: number }[]) {
  const needs = new Map<string, number>();
  const [recipe, variants] = await Promise.all([
    c.db.recipeLine.findMany({ where: { itemId: { in: items.map((i) => i.menuItemId) } } }), c.db.variant.findMany({ where: { id: { in: items.flatMap((i) => i.variantId ?? []) } } }),
  ]);
  for (const i of items) {
    const mult = variants.find((v) => v.id === i.variantId)?.recipeMult ?? 1;
    for (const l of recipe) if (l.itemId === i.menuItemId) needs.set(l.ingredientId, (needs.get(l.ingredientId) ?? 0) + l.qty * i.qty * mult);
  }
  return needs;
}
hooks.onConfirmed.push(async (c, items, orderId) => {
  if (!c.features.inventory) return;
  const needs = await needsOf(c, items);
  const used = await c.db.ingredient.findMany({ where: { id: { in: [...needs.keys()] } } });
  for (const ing of used) await deduct(c, ing, needs.get(ing.id)!, orderId);
  if (needs.size) c.emit({ type: 'inventory' });
});
/** A void before cooking puts the ingredients back; after that the food is already used. */
hooks.onVoided.push(async (c, items, orderId) => {
  const tk = await c.db.ticket.findFirst({ where: { orderId } });
  if (tk?.status !== 'NEW') return;
  // Give back only what the dishes still on the order no longer need, and never more than was really taken from each batch.
  const still = await needsOf(c, await c.db.orderItem.findMany({ where: { orderId, status: 'active' } }));
  for (const ingredientId of (await needsOf(c, items)).keys()) {
    const taken = new Map<string, number>();
    for (const m of await c.db.stockMovement.findMany({ where: { orderId, ingredientId, batchId: { not: null } }, orderBy: { createdAt: 'desc' } })) taken.set(m.batchId!, (taken.get(m.batchId!) ?? 0) + (m.type === 'out' ? m.qty : -m.qty));
    let back = [...taken.values()].reduce((a, b) => a + b, 0) - (still.get(ingredientId) ?? 0);
    for (const [batchId, qty] of taken) {
      const n = Math.min(back, qty);
      if (n <= 0.0001) continue;
      back -= n;
      await c.db.stockBatch.update({ where: { id: batchId }, data: { qtyLeft: { increment: n } } });
      await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId, batchId, type: 'in', qty: n, reason: 'cancelled before cooking', costPaise: 0, orderId, createdAt: c.now() } });
    }
  }
  c.emit({ type: 'inventory' });
});

export async function stockLevels(c: Ctx) {
  const today = c.today();
  const list = await c.db.ingredient.findMany({ where: { archived: false }, include: { batches: { where: { qtyLeft: { gt: 0 } } } }, orderBy: { name: 'asc' } });
  return list.map(({ batches, ...i }) => {
    const ok = batches.filter(usable(today)).sort(fefo);
    const stock = ok.reduce((s, b) => s + b.qtyLeft, 0);
    return { ...i, stock, low: stock <= i.reorderLevel, nextExpiry: ok[0]?.expiresOn ?? null, expiredQty: batches.reduce((s, b) => s + b.qtyLeft, 0) - stock, batches: ok };
  });
}
staff('GET /inventory', KITCHEN, F, async ({ ctx }) => ({ ingredients: await stockLevels(ctx), today: ctx.today() }));
const ingBody = z.object({ name: zName(80), unit: z.enum(UNITS), reorderLevel: z.number().min(0), costPaise: z.number().min(0) });
staff('POST /ingredients', MANAGE, { ...F, body: ingBody.partial().required({ name: true, unit: true }) }, ({ ctx, body }) => ctx.db.ingredient.create({ data: { ...body, outletId: ctx.outletId } }));
staff('PATCH /ingredients/:id', MANAGE, { ...F, body: ingBody.omit({ unit: true }).extend({ archived: z.boolean() }).partial() }, async ({ ctx, params, body }) => {
  if (body.archived && (await ctx.db.recipeLine.count({ where: { ingredientId: params.id } }))) throw conflict('This ingredient is still used in a recipe');
  return ctx.db.ingredient.update({ where: { id: params.id }, data: body });
});
/** "Heritage Fresh Paneer 1kg" should find Paneer: longest ingredient name contained in the label, then most shared words. */
export function matchIngredient<T extends { id: string; name: string }>(label: string, list: T[]): T | null {
  const s = label.toLowerCase();
  const inside = list.filter((i) => s.includes(i.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
  if (inside) return inside;
  const words = new Set(s.split(/\W+/).filter((w) => w.length > 3));
  const score = (i: T) => i.name.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length;
  const best = [...list].sort((a, b) => score(b) - score(a))[0];
  return best && score(best) > 0 ? best : null;
}
staff('POST /inventory/ocr', KITCHEN, { ...F, body: z.object({ dataUrl: zDataUrl }) }, async ({ ctx, body }) => {
  const image = decodeDataUrl(body.dataUrl), mime = sniff(image);
  if (!mime?.startsWith('image/')) throw bad('Take a photo of the label');
  const r = await readLabel(ctx, { image, mime });
  const data = r.data;
  return { data, ingredientId: matchIngredient(data.name, await ctx.db.ingredient.findMany({ where: { archived: false } }))?.id ?? null, model: r.model, fallbackUsed: r.fallbackUsed };
});
staff('POST /inventory/stock-in', KITCHEN, { ...F, body: z.object({ ingredientId: z.string(), qty, batchNo: zText(40).default(''), expiresOn: zDay.nullish(), costPaise: z.number().min(0).optional(), supplier: zText(100).default(''), dataUrl: zDataUrl.optional() }) }, async ({ ctx, body }) => {
  const { dataUrl, qty: q, ...d } = body;
  const ing = must(await ctx.db.ingredient.findUnique({ where: { id: d.ingredientId } }), 'Ingredient not found');
  if (d.expiresOn && d.expiresOn < ctx.today()) throw bad(`This batch expired on ${formatDay(d.expiresOn)}. Do not accept it.`);
  const f = dataUrl ? await saveFile(ctx, 'stock_label', dataUrl, { imagesOnly: true }) : null;
  return ctx.tx(async (c) => {
    const cost = d.costPaise ?? ing.costPaise;
    const b = await c.db.stockBatch.create({ data: { ...d, costPaise: cost, outletId: c.outletId, qtyIn: q, qtyLeft: q, labelFileId: f?.id, receivedAt: c.now() } });
    await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId: ing.id, batchId: b.id, type: 'in', qty: q, reason: 'purchase', costPaise: q * cost, actorId: c.actor!.userId, createdAt: c.now() } });
    if (d.costPaise) await c.db.ingredient.update({ where: { id: ing.id }, data: { costPaise: d.costPaise } });
    c.emit({ type: 'inventory' });
    return b;
  });
});
export async function expiringBatches(c: Ctx, take = 100) {
  const today = c.today();
  const bs = (await c.db.stockBatch.findMany({ where: { qtyLeft: { gt: 0 }, expiresOn: { not: null } }, include: { ingredient: true }, orderBy: [{ expiresOn: 'asc' }, { receivedAt: 'asc' }], take }));
  return bs.map((b) => ({ id: b.id, ingredientId: b.ingredientId, name: b.ingredient.name, unit: b.ingredient.unit, batchNo: b.batchNo, qtyLeft: b.qtyLeft, expiresOn: b.expiresOn!, daysLeft: daysBetween(today, b.expiresOn!), valuePaise: Math.round(b.qtyLeft * (b.costPaise || b.ingredient.costPaise)) }));
}
staff('GET /inventory/use-first', KITCHEN, F, async ({ ctx }) => ({ batches: await expiringBatches(ctx) }));
staff('POST /inventory/waste', KITCHEN, { ...F, body: z.object({ batchId: z.string(), qty, reason: z.enum(WASTE_REASONS) }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const b = must(await c.db.stockBatch.findUnique({ where: { id: body.batchId }, include: { ingredient: true } }), 'Batch not found');
  const r = await c.db.stockBatch.updateMany({ where: { id: b.id, qtyLeft: { gte: body.qty } }, data: { qtyLeft: { decrement: body.qty } } });
  if (!r.count) throw bad(`Only ${b.qtyLeft} ${b.ingredient.unit} left in this batch`);
  await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId: b.ingredientId, batchId: b.id, type: 'waste', qty: body.qty, reason: body.reason, costPaise: body.qty * (b.costPaise || b.ingredient.costPaise), actorId: c.actor!.userId, createdAt: c.now() } });
  c.emit({ type: 'inventory' });
}));
/** Physical count: brings the records in line with the shelf. */
staff('POST /inventory/count', MANAGE, { ...F, body: z.object({ ingredientId: z.string(), counted: z.number().min(0) }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const i = (await stockLevels(c)).find((x) => x.id === body.ingredientId);
  if (!i) throw notFound('Ingredient not found');
  let diff = body.counted - i.stock;
  if (diff > 0) await c.db.stockBatch.create({ data: { outletId: c.outletId, ingredientId: i.id, batchNo: 'COUNT', qtyIn: diff, qtyLeft: diff, costPaise: i.costPaise, receivedAt: c.now() } });
  for (const b of i.batches) { if (diff >= 0) break; const n = Math.min(b.qtyLeft, -diff); diff += n; await c.db.stockBatch.update({ where: { id: b.id }, data: { qtyLeft: { decrement: n } } }); }
  await c.db.stockMovement.create({ data: { outletId: c.outletId, ingredientId: i.id, type: 'adjust', qty: body.counted - i.stock, reason: 'stock count', costPaise: 0, actorId: c.actor!.userId, createdAt: c.now() } });
  await c.audit('stock.count', 'Ingredient', i.id, { stock: i.stock }, { stock: body.counted });
  c.emit({ type: 'inventory' });
}));
staff('GET /inventory/waste', MANAGE, F, async ({ ctx, query }) => {
  const from = zDay.catch(addDays(ctx.today(), -29)).parse(query.get('from'));
  const rows = await ctx.db.stockMovement.findMany({ where: { type: 'waste', createdAt: { gte: zonedDayStart(from, ctx.tz) } }, include: { ingredient: true }, orderBy: { createdAt: 'desc' } });
  return { from, totalPaise: Math.round(rows.reduce((s, r) => s + r.costPaise, 0)), rows: rows.map((r) => ({ id: r.id, name: r.ingredient.name, unit: r.ingredient.unit, qty: r.qty, reason: r.reason, costPaise: Math.round(r.costPaise), createdAt: r.createdAt })) };
});
staff('PUT /menu/items/:id/recipe', MANAGE, { ...F, body: z.object({ lines: z.array(z.object({ ingredientId: z.string(), qty })).max(40) }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  must(await c.db.menuItem.findUnique({ where: { id: params.id } }), 'Dish not found');
  const ids = new Set(body.lines.map((l) => l.ingredientId));
  if (ids.size !== body.lines.length) throw bad('Each ingredient can appear only once');
  if ((await c.db.ingredient.count({ where: { id: { in: [...ids] } } })) !== ids.size) throw notFound('Ingredient not found');
  await c.db.recipeLine.deleteMany({ where: { itemId: params.id } });
  await c.db.recipeLine.createMany({ data: body.lines.map((l) => ({ ...l, itemId: params.id, outletId: c.outletId })) });
  c.emit({ type: 'menu' });
}));

export async function runExpiryAlerts(ctx: Ctx) {
  if (!ctx.features.inventory) return;
  await ctx.tx(async (c) => {
    const soon = (await expiringBatches(c, 500)).filter((b) => b.daysLeft <= c.settings.expiryAlertDays);
    const low = (await stockLevels(c)).filter((i) => i.low);
    const when = (d: number) => (d < 0 ? 'expired' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `${d} days`);
    if (soon.length) {
      const items = soon.slice(0, 8).map((b) => `${b.name} ${b.batchNo} (${when(b.daysLeft)})`).join(', ') + (soon.length > 8 ? ` and ${soon.length - 8} more` : '');
      for (const p of await managerContacts(c)) await sendMessage(c, { channel: 'whatsapp', type: 'expiry_alert', to: p.phone, toName: p.name, vars: { restaurant: c.outlet.name, items }, payload: { batches: soon.map((b) => b.id) } });
      await raiseAlert(c, { kind: 'stock_expiry', title: `Use first: ${items}`, targetRole: 'manager' });
    }
    if (low.length) await raiseAlert(c, { kind: 'low_stock', title: `Low stock: ${low.slice(0, 6).map((i) => i.name).join(', ')}${low.length > 6 ? ` and ${low.length - 6} more` : ''}`, targetRole: 'manager' });
  });
}
onDaily('stock-expiry', 8, runExpiryAlerts);
