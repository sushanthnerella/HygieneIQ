import { z } from 'zod';
import { accuracy, predictDay, type HourGrid } from '@/lib/forecast';
import { addDays, dayKey, localHour, weekday, zonedDayStart } from '@/lib/time';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { MANAGE } from '../roles';
import { onDaily } from '../schedule';
import { zDay, zName } from '../validate';
import { stockLevels, expiringBatches } from './inventory';

const F = { feature: 'ai' as const };
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TEST_DAYS = 7;
/** Rules of thumb for staffing; shown to the owner next to the suggestion. */
export const STAFF_RULE = { ordersPerWaiterHour: 6, ordersPerCookHour: 8 };

async function load(c: Ctx) {
  const today = c.today(), since = zonedDayStart(addDays(today, -90), c.tz), start = zonedDayStart(today, c.tz);
  const [orders, items, sessions] = await Promise.all([
    c.db.order.findMany({ where: { status: 'CONFIRMED', placedAt: { gte: since, lt: start } }, select: { placedAt: true } }),
    c.db.orderItem.findMany({ where: { status: 'active', order: { status: 'CONFIRMED' }, createdAt: { gte: zonedDayStart(addDays(today, -56), c.tz), lt: start } }, select: { menuItemId: true, qty: true, createdAt: true } }),
    c.db.tableSession.aggregate({ where: { status: 'closed', openedAt: { gte: since }, orders: { some: {} } }, _avg: { covers: true } }),
  ]);
  const grid: HourGrid = new Map();
  for (const o of orders) { const d = dayKey(o.placedAt, c.tz); const g = grid.get(d) ?? Array<number>(24).fill(0); g[localHour(o.placedAt, c.tz)]++; grid.set(d, g); }
  return { today, grid, items, covers: sessions._avg.covers ?? 2 };
}
export async function runForecast(c: Ctx) {
  const { today, grid, items, covers } = await load(c);
  const special = new Map((await c.db.specialDay.findMany({ where: { dayKey: { gte: today } } })).map((s) => [s.dayKey, s]));
  const menu = new Map((await c.db.menuItem.findMany({ where: { archived: false } })).map((m) => [m.id, m.name]));
  // Portions per order for each dish on each weekday; also overall, for dishes a weekday has never seen.
  const ordersBy = Array<number>(7).fill(0), qtyBy = new Map<string, number[]>();
  for (const [d, g] of grid) if (d >= addDays(today, -56)) ordersBy[weekday(d)] += g.reduce((a, b) => a + b, 0);
  for (const i of items) { const q = qtyBy.get(i.menuItemId) ?? Array<number>(7).fill(0); q[weekday(dayKey(i.createdAt, c.tz))] += i.qty; qtyBy.set(i.menuItemId, q); }

  const days = Array.from({ length: 7 }, (_, n) => {
    const day = addDays(today, n), dow = weekday(day), sp = special.get(day);
    const hours = predictDay(grid, day, today).map((x, hour) => ({ hour, orders: x * (sp?.multiplier ?? 1) })).filter((h) => h.orders > 0.05).map((h) => ({ ...h, covers: h.orders * covers }));
    const total = hours.reduce((s, h) => s + h.orders, 0);
    const peak = (from: number, to: number) => Math.max(0, ...hours.filter((h) => h.hour >= from && h.hour < to).map((h) => h.orders));
    const need = (p: number) => ({ waiters: p ? Math.max(1, Math.ceil(p / STAFF_RULE.ordersPerWaiterHour)) : 0, kitchen: p ? Math.max(1, Math.ceil(p / STAFF_RULE.ordersPerCookHour)) : 0 });
    const prep = [...qtyBy].filter(([id]) => menu.has(id)).map(([menuItemId, q]) => ({ menuItemId, name: menu.get(menuItemId)!, qty: Math.round(ordersBy[dow] ? (q[dow] / ordersBy[dow]) * total : 0) })).filter((p) => p.qty > 0).sort((a, b) => b.qty - a.qty);
    return { dayKey: day, day: DAY_NAMES[dow], special: sp?.name ?? null, orders: total, covers: total * covers, hours, staffing: { ...need(peak(0, 24)), lunch: need(peak(11, 17)), dinner: need(peak(17, 24)) }, prep };
  });
  const top = Math.max(0, ...days.flatMap((d) => d.hours.map((h) => h.orders)));
  const rushHours = days.flatMap((d) => {
    const out: { day: string; dayKey: string; from: number; to: number; orders: number }[] = [];
    for (const h of d.hours.filter((x) => x.orders >= top * 0.6)) { const last = out.at(-1); if (last?.to === h.hour) { last.to++; last.orders += h.orders; } else out.push({ day: d.day, dayKey: d.dayKey, from: h.hour, to: h.hour + 1, orders: h.orders }); }
    return out;
  });
  // Honest accuracy: predict each of the last 7 days using only what was known before that week began.
  const cut = addDays(today, -TEST_DAYS), pairs = [];
  for (let n = 0; n < TEST_DAYS; n++) { const d = addDays(cut, n), p = predictDay(grid, d, cut), a = grid.get(d) ?? []; for (let h = 0; h < 24; h++) if (p[h] > 0.05 || a[h]) pairs.push({ dayKey: d, hour: h, predicted: p[h], actual: a[h] ?? 0 }); }
  return { today, historyDays: grid.size, days, rushHours, staffRule: STAFF_RULE, accuracy: { ...accuracy(pairs), testDays: TEST_DAYS, from: cut, pairs } };
}
staff('GET /ai/forecast', MANAGE, F, async ({ ctx }) => ({ ...(await runForecast(ctx)), specialDays: await ctx.db.specialDay.findMany({ where: { dayKey: { gte: ctx.today() } }, orderBy: { dayKey: 'asc' } }), history: await ctx.db.forecastAccuracy.findMany({ orderBy: { dayKey: 'desc' }, take: 30, select: { dayKey: true, mape: true } }) }));
staff('POST /ai/special-days', MANAGE, { ...F, body: z.object({ dayKey: zDay, name: zName(60), multiplier: z.number().min(0).max(5) }) }, ({ ctx, body }) =>
  ctx.db.specialDay.upsert({ where: { outletId_dayKey: { outletId: ctx.outletId, dayKey: body.dayKey } }, update: body, create: { ...body, outletId: ctx.outletId } }));
staff('DELETE /ai/special-days/:id', MANAGE, F, async ({ ctx, params }) => { await ctx.db.specialDay.delete({ where: { id: params.id } }); });
onDaily('forecast', 5, async (c) => {
  if (!c.features.ai) return;
  const f = await runForecast(c);
  await c.tx(async (x) => {
    await x.db.forecast.deleteMany({ where: { dayKey: { gte: f.today } } });
    await x.db.forecast.createMany({ data: f.days.flatMap((d) => d.hours.map((h) => ({ outletId: x.outletId, dayKey: d.dayKey, hour: h.hour, orders: h.orders, covers: h.covers, createdAt: x.now() }))) });
    await x.db.forecastAccuracy.create({ data: { outletId: x.outletId, dayKey: f.today, mape: f.accuracy.mape, detail: { wape: f.accuracy.wape, testDays: TEST_DAYS }, createdAt: x.now() } });
  });
});

/** AI-02, INV-05: expected dishes, through recipes, against stock that will still be good. */
export async function purchasePlan(c: Ctx, horizon: number) {
  const f = await runForecast(c);
  const need = new Map<string, number>();
  const recipes = await c.db.recipeLine.findMany();
  for (const p of f.days.slice(0, horizon).flatMap((d) => d.prep)) for (const l of recipes) if (l.itemId === p.menuItemId) need.set(l.ingredientId, (need.get(l.ingredientId) ?? 0) + l.qty * p.qty);
  const first = await expiringBatches(c, 500);
  const lines = (await stockLevels(c)).map((i) => {
    const needed = Math.round(need.get(i.id) ?? 0), buy = Math.max(0, Math.round(needed + i.reorderLevel - i.stock));
    return { ingredientId: i.id, name: i.name, unit: i.unit, needed, usableStock: i.stock, reorderLevel: i.reorderLevel, buy, costPaise: Math.round(buy * i.costPaise), useFirst: first.find((b) => b.ingredientId === i.id && b.daysLeft >= 0 && b.daysLeft <= c.settings.expiryAlertDays) ?? null };
  }).filter((l) => l.buy > 0 || l.useFirst).sort((a, b) => b.costPaise - a.costPaise);
  return { horizon, from: f.today, to: addDays(f.today, horizon - 1), lines, totalPaise: lines.reduce((s, l) => s + l.costPaise, 0) };
}
staff('GET /ai/purchase-plan', MANAGE, F, ({ ctx, query }) => purchasePlan(ctx, Math.min(7, Math.max(1, Number(query.get('days')) || 3))));
