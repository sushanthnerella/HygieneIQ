import { z } from 'zod';
import { formatPaise } from '@/lib/money';
import { addDays, daysBetween, formatDay, weekday, zonedDayStart } from '@/lib/time';
import { runAi } from '../ai';
import { describeTask, type Described } from '../ai/tasks';
import { ollamaUp } from '../ai/provider';
import { open, staff } from '../api/router';
import type { CustomerCtx } from '../api/access';
import type { Ctx } from '../ctx';
import { env } from '../env';
import { sendMessage } from '../messaging';
import { MANAGE } from '../roles';
import { onDaily } from '../schedule';
import { zName, zText } from '../validate';
import { daySummary } from './billing';
import { managerContacts, readiness } from './compliance';
import { expiringBatches } from './inventory';

const F = { feature: 'ai' as const };

// ---------- MENU-04: popular dishes and pairings ----------
interface Pairs { at: number; count: Map<string, number>; pair: Map<string, Map<string, number>>; baskets: number }
const cache = new Map<string, Pairs>();
/** Counts which dishes share a table's order, over 90 days. Kept for 10 minutes. */
async function pairings(c: Ctx): Promise<Pairs> {
  const hit = cache.get(c.outletId);
  if (hit && Date.now() - hit.at < 600_000) return hit;
  const rows = await c.db.orderItem.findMany({ where: { status: 'active', order: { status: 'CONFIRMED' }, createdAt: { gte: zonedDayStart(addDays(c.today(), -90), c.tz) } }, select: { menuItemId: true, order: { select: { sessionId: true } } } });
  const baskets = new Map<string, Set<string>>();
  for (const r of rows) { const b = baskets.get(r.order.sessionId) ?? new Set(); b.add(r.menuItemId); baskets.set(r.order.sessionId, b); }
  const count = new Map<string, number>(), pair = new Map<string, Map<string, number>>();
  for (const b of baskets.values()) for (const a of b) {
    count.set(a, (count.get(a) ?? 0) + 1);
    const m = pair.get(a) ?? new Map<string, number>(); pair.set(a, m);
    for (const x of b) if (x !== a) m.set(x, (m.get(x) ?? 0) + 1);
  }
  const p = { at: Date.now(), count, pair, baskets: baskets.size };
  cache.set(c.outletId, p);
  return p;
}
/** Pairs score by how much more often they occur together than chance, weighted by how sure we are. */
export function goesWith(p: Pick<Pairs, 'count' | 'pair' | 'baskets'>, have: string[]): string[] {
  const score = new Map<string, number>();
  for (const a of have) for (const [b, n] of p.pair.get(a) ?? []) {
    if (have.includes(b) || n < 3) continue;
    const lift = (n * p.baskets) / (p.count.get(a)! * p.count.get(b)!);
    if (lift > 1) score.set(b, Math.max(score.get(b) ?? 0, (n / p.count.get(a)!) * Math.min(3, lift)));
  }
  return [...score].sort((x, y) => y[1] - x[1]).map(([id]) => id);
}
open<undefined, CustomerCtx>('GET /c/suggest', 'customer', {}, async ({ ctx: { c, session } }) => {
  if (!c.features.ai) return { popular: [], goesWith: [] };
  const [p, menu, ordered, s] = await Promise.all([pairings(c), c.db.menuItem.findMany({ where: { archived: false, available: true } }), c.db.orderItem.findMany({ where: { order: { sessionId: session.id }, status: 'active' }, select: { menuItemId: true } }), c.db.tableSession.findUniqueOrThrow({ where: { id: session.id } })]);
  const have = [...new Set([...((s.cart as { lines?: { menuItemId: string }[] }).lines ?? []).map((l) => l.menuItemId), ...ordered.map((o) => o.menuItemId)])];
  const out = (ids: string[], n: number) => ids.flatMap((id) => { const m = menu.find((x) => x.id === id); return m ? [{ id, name: m.name }] : []; }).slice(0, n);
  return { popular: out([...p.count].sort((a, b) => b[1] - a[1]).map(([id]) => id), 6), goesWith: out(goesWith(p, have), 4) };
});

// ---------- MENU-05 ----------
staff('POST /ai/describe', MANAGE, { ...F, body: z.object({ name: zName(120), nameHi: zText(120).optional(), nameTe: zText(120).optional(), diet: z.enum(['veg', 'nonveg', 'egg']).default('veg'), spiceLevel: z.number().int().min(0).max(3).default(0), ingredients: z.array(zText(60)).max(20).default([]) }) }, async ({ ctx, body }) => {
  const r = await runAi(ctx, describeTask, body), safe = describeTask.fallback(body) as Described;
  for (const l of ['en', 'hi', 'te'] as const) if (!env.describeLangs.includes(l)) r.data[l] = safe[l];
  return r;
});

// ---------- MENU-06 ----------
const ADVICE = {
  Star: 'Popular and profitable. Keep the quality steady and show it first.', Plowhorse: 'Popular but earns little. Try a small price rise or a cheaper recipe.',
  Puzzle: 'Earns well but few order it. Rename it, add a photo, or have waiters suggest it.', Dog: 'Few order it and it earns little. Consider removing it.',
};
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
export async function menuEngineering(c: Ctx, days = 90) {
  const since = zonedDayStart(addDays(c.today(), -days), c.tz);
  const [menu, sold, ratings] = await Promise.all([
    c.db.menuItem.findMany({ where: { archived: false }, include: { recipe: { include: { ingredient: true } }, variants: true, category: true } }),
    c.db.orderItem.findMany({ where: { status: 'active', order: { status: 'CONFIRMED' }, createdAt: { gte: since } }, select: { menuItemId: true, qty: true, unitPricePaise: true, variantId: true } }),
    c.db.itemRating.groupBy({ by: ['menuItemId'], where: { rating: { not: null } }, _avg: { rating: true } }),
  ]);
  const rows = menu.map((m) => {
    const mine = sold.filter((s) => s.menuItemId === m.id), qty = mine.reduce((s, x) => s + x.qty, 0), base = m.recipe.reduce((s, r) => s + r.qty * r.ingredient.costPaise, 0);
    const mult = (id: string | null) => m.variants.find((v) => v.id === id)?.recipeMult ?? 1;
    const price = qty ? mine.reduce((s, x) => s + x.qty * x.unitPricePaise, 0) / qty : m.pricePaise, cost = base * (qty ? mine.reduce((s, x) => s + x.qty * mult(x.variantId), 0) / qty : 1);
    return { id: m.id, name: m.name, category: m.category.name, qty, pricePaise: Math.round(price), costPaise: Math.round(cost), marginPaise: Math.round(price - cost), hasRecipe: m.recipe.length > 0, rating: ratings.find((r) => r.menuItemId === m.id)?._avg.rating ?? null };
  });
  const medianQty = median(rows.map((r) => r.qty)), medianMarginPaise = median(rows.map((r) => r.marginPaise));
  const cls = (r: (typeof rows)[number]) => (r.qty >= medianQty ? (r.marginPaise >= medianMarginPaise ? 'Star' : 'Plowhorse') : r.marginPaise >= medianMarginPaise ? 'Puzzle' : 'Dog') as keyof typeof ADVICE;
  return { days, medianQty, medianMarginPaise, advice: ADVICE, items: rows.map((r) => ({ ...r, class: cls(r) })).sort((a, b) => b.qty * b.marginPaise - a.qty * a.marginPaise) };
}
staff('GET /ai/menu-engineering', MANAGE, F, ({ ctx }) => menuEngineering(ctx));

// ---------- AI-06: digest. Figures come straight from the database; no model rewrites them. ----------
export async function digest(c: Ctx, period: 'day' | 'week' = 'day') {
  const to = addDays(c.today(), -1), from = period === 'week' ? addDays(to, -6) : to;
  const range = { gte: zonedDayStart(from, c.tz), lt: zonedDayStart(addDays(to, 1), c.tz) };
  const [{ summary: s }, prev, top, fb, soon, ready, docs] = await Promise.all([
    daySummary(c, from, to), daySummary(c, addDays(from, -7), addDays(to, -7)),
    c.db.orderItem.groupBy({ by: ['name'], where: { status: 'active', order: { status: 'CONFIRMED' }, createdAt: range }, _sum: { qty: true }, orderBy: { _sum: { qty: 'desc' } }, take: 3 }),
    c.db.feedback.findMany({ where: { submittedAt: range } }), expiringBatches(c, 50), readiness(c), c.db.complianceDocument.findMany({ where: { replaced: false, expiresOn: { not: null, lte: addDays(c.today(), 30) } } }),
  ]);
  const change = prev.summary.netPaise ? Math.round(((s.netPaise - prev.summary.netPaise) / prev.summary.netPaise) * 100) : null;
  const avg = fb.length ? (fb.reduce((x, f) => x + (f.overall ?? 0), 0) / fb.length).toFixed(1) : null;
  const near = soon.filter((b) => b.daysLeft <= c.settings.expiryAlertDays);
  const lines = [
    `${c.outlet.name}, ${from === to ? formatDay(to) : `${formatDay(from)} to ${formatDay(to)}`}`,
    `Sales ${formatPaise(s.netPaise)} from ${s.bills} bills${change === null ? '' : ` (${change >= 0 ? '+' : ''}${change}% against the same ${period === 'week' ? 'days' : 'day'} last week)`}`,
    top.length && `Top dishes: ${top.map((t) => `${t.name} (${t._sum.qty})`).join(', ')}`,
    avg ? `Rating ${avg} of 5 from ${fb.length} guests${fb.filter((f) => (f.overall ?? 5) <= 2).length ? `, ${fb.filter((f) => (f.overall ?? 5) <= 2).length} unhappy` : ''}` : 'No ratings received',
    near.length ? `Use first: ${near.slice(0, 4).map((b) => `${b.name} (${b.daysLeft < 0 ? 'expired' : `${b.daysLeft}d`})`).join(', ')}` : 'No stock close to expiry',
    `Compliance ${ready.score} of 100${docs.length ? `. ${docs.length} document${docs.length > 1 ? 's' : ''} due within 30 days, next in ${Math.min(...docs.map((d) => daysBetween(c.today(), d.expiresOn!)))}d` : ''}`,
  ].filter(Boolean);
  return { from, to, text: lines.join('\n') };
}
staff('GET /ai/digest', MANAGE, F, ({ ctx, query }) => digest(ctx, query.get('period') === 'week' ? 'week' : 'day'));
onDaily('owner-digest', 8, async (c) => {
  if (!c.features.ai || !(await c.db.bill.count())) return;
  const texts = [await digest(c), ...(weekday(c.today()) === 1 ? [await digest(c, 'week')] : [])];
  await c.tx(async (x) => { for (const d of texts) for (const p of await managerContacts(x)) await sendMessage(x, { channel: 'whatsapp', type: 'owner_digest', to: p.phone, toName: p.name, vars: { text: d.text } }); });
});

staff('GET /ai/status', MANAGE, F, async ({ ctx }) => {
  const runs = await ctx.db.aiRun.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  const up = env.aiProvider !== 'fallback' && (await ollamaUp());
  return { mode: env.aiProvider, ollama: up, textModel: env.textModel, writingModel: env.writingModel, visionModel: env.visionModel, runs: runs.slice(0, 15), total: runs.length, fallbacks: runs.filter((r) => r.fallbackUsed).length };
});
