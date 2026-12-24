import { z } from 'zod';
import { formatPaise } from '@/lib/money';
import { addDays, dayKey, daysInMonth, formatDay, minutesToClock, weekday, zonedDayStart } from '@/lib/time';
import { runAi } from '../ai';
import { TOOLS, askTask, explicit, type ToolChoice } from '../ai/tasks';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { bad } from '../errors';
import { MANAGE } from '../roles';
import { zName } from '../validate';
import { daySummary } from './billing';
import { DOC_TYPES, type DocType } from '../ai/ocr';
import { runForecast } from './forecast';
import { stockLevels, expiringBatches } from './inventory';
import { staffMetrics } from './people';

type Row = Record<string, string | number | null>;
interface Answer { rows: Row[]; answer: string; range?: { from: string; to: string } }

export function resolveRange(c: Ctx, r: ToolChoice['range']): { from: string; to: string } {
  const t = c.today(), mon = addDays(t, -((weekday(t) + 6) % 7)), m1 = `${t.slice(0, 7)}-01`, prev = addDays(m1, -1).slice(0, 7);
  return { today: { from: t, to: t }, yesterday: { from: addDays(t, -1), to: addDays(t, -1) }, this_week: { from: mon, to: t }, last_week: { from: addDays(mon, -7), to: addDays(mon, -1) }, last_7_days: { from: addDays(t, -7), to: addDays(t, -1) }, this_month: { from: m1, to: t }, last_month: { from: `${prev}-01`, to: `${prev}-${daysInMonth(prev)}` }, last_30_days: { from: addDays(t, -30), to: addDays(t, -1) } }[r];
}
const span = (r: { from: string; to: string }) => (r.from === r.to ? `on ${formatDay(r.from)}` : `from ${formatDay(r.from)} to ${formatDay(r.to)}`);
const within = (c: Ctx, r: { from: string; to: string }) => ({ gte: zonedDayStart(r.from, c.tz), lt: zonedDayStart(addDays(r.to, 1), c.tz) });

/** Every tool only reads, and only through the restaurant's own scoped database client. */
const tools: Record<Exclude<ToolChoice['tool'], 'none'>, (c: Ctx, a: ToolChoice) => Promise<Answer>> = {
  async top_dishes(c, a) {
    const range = resolveRange(c, a.range);
    const g = await c.db.orderItem.groupBy({ by: ['name'], where: { status: 'active', order: { status: 'CONFIRMED' }, createdAt: within(c, range) }, _sum: { qty: true }, orderBy: { _sum: { qty: a.order === 'worst' ? 'asc' : 'desc' } }, take: a.limit });
    const rows = g.map((x) => ({ name: x.name, qty: x._sum.qty ?? 0 }));
    return { rows, range, answer: rows.length ? `${a.order === 'worst' ? 'Least' : 'Most'} ordered dishes ${span(range)}: ${rows.map((r, i) => `${i + 1}. ${r.name} (${r.qty})`).join(', ')}.` : `No orders ${span(range)}.` };
  },
  async sales_summary(c, a) {
    const range = resolveRange(c, a.range), { summary: s } = await daySummary(c, range.from, range.to);
    return { range, rows: [{ label: 'Net sales', value: formatPaise(s.netPaise) }, { label: 'Bills', value: s.bills }, { label: 'Average bill', value: formatPaise(s.bills ? Math.round(s.grossPaise / s.bills) : 0) }, ...Object.entries(s.byMethod).map(([k, v]) => ({ label: k.toUpperCase(), value: formatPaise(v) }))], answer: `Sales ${span(range)} were ${formatPaise(s.netPaise)} from ${s.bills} bills.${s.refunds ? ` That is after ${formatPaise(s.refundPaise)} of refunds.` : ''}` };
  },
  async sales_by_day(c, a) {
    const range = resolveRange(c, a.range), { bills } = await daySummary(c, range.from, range.to), by = new Map<string, number>();
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) by.set(d, 0);
    for (const b of bills) { const d = dayKey(b.paidAt!, c.tz); by.set(d, (by.get(d) ?? 0) + b.totalPaise); }
    const best = [...by].sort((x, y) => y[1] - x[1])[0];
    return { range, rows: [...by].map(([d, v]) => ({ day: formatDay(d), sales: formatPaise(v) })), answer: `Daily sales ${span(range)}. The best day was ${formatDay(best[0])} with ${formatPaise(best[1])}.` };
  },
  async ratings(c, a) {
    const range = resolveRange(c, a.range), f = await c.db.feedback.findMany({ where: { submittedAt: within(c, range) } });
    if (!f.length) return { rows: [], range, answer: `No feedback ${span(range)}.` };
    const topics = new Map<string, number>();
    for (const x of f.filter((y) => y.sentiment === 'negative')) for (const t of x.topics as string[]) topics.set(t, (topics.get(t) ?? 0) + 1);
    const rows = [...topics].sort((x, y) => y[1] - x[1]).map(([topic, complaints]) => ({ topic, complaints }));
    return { range, rows, answer: `Average rating ${(f.reduce((s, x) => s + (x.overall ?? 0), 0) / f.length).toFixed(1)} of 5 from ${f.length} guests ${span(range)}. ${rows.length ? `Complaints were about ${rows.map((r) => `${r.topic} (${r.complaints})`).join(', ')}.` : 'No complaints with a comment.'}` };
  },
  async expiring_stock(c) {
    const rows = (await expiringBatches(c, 200)).filter((b) => b.daysLeft <= 7).map((b) => ({ ingredient: b.name, batch: b.batchNo, left: `${Math.round(b.qtyLeft)} ${b.unit}`, expires: formatDay(b.expiresOn), days: b.daysLeft }));
    return { rows, answer: rows.length ? `${rows.length} batches expire within 7 days. First: ${rows[0].ingredient}, ${rows[0].expires}.` : 'Nothing expires within 7 days.' };
  },
  async low_stock(c) {
    const rows = (await stockLevels(c)).filter((i) => i.low).map((i) => ({ ingredient: i.name, stock: `${Math.round(i.stock)} ${i.unit}`, reorder: `${i.reorderLevel} ${i.unit}` }));
    return { rows, answer: rows.length ? `${rows.length} ingredients are at or below their reorder level: ${rows.slice(0, 5).map((r) => r.ingredient).join(', ')}.` : 'Every ingredient is above its reorder level.' };
  },
  async compliance_due(c) {
    const docs = await c.db.complianceDocument.findMany({ where: { replaced: false, expiresOn: { not: null, lte: addDays(c.today(), 60) } }, orderBy: { expiresOn: 'asc' } });
    const rows = docs.map((d) => ({ document: DOC_TYPES[d.type as DocType]?.label ?? d.title, expires: formatDay(d.expiresOn!), state: d.expiresOn! < c.today() ? 'expired' : 'due' }));
    return { rows, answer: rows.length ? `${rows.length} documents are expired or due within 60 days. First: ${rows[0].document}, ${rows[0].expires}.` : 'No documents are due within 60 days.' };
  },
  async forecast(c) {
    const f = await runForecast(c), hr = (h: number) => minutesToClock(h * 60);
    const rows = f.days.map((d) => ({ day: `${d.day} ${formatDay(d.dayKey)}`, orders: Math.round(d.orders), waiters: d.staffing.waiters }));
    return { rows, range: { from: f.days[0].dayKey, to: f.days[6].dayKey }, answer: f.rushHours.length ? `Expected rush: ${f.rushHours.map((r) => `${r.day} ${hr(r.from)} to ${hr(r.to)} (about ${Math.round(r.orders)} orders)`).join(', ')}.` : 'There is not enough order history to forecast yet.' };
  },
  async staff_attendance(c, a) {
    const range = resolveRange(c, a.range), m = await staffMetrics(c, range.from, range.to);
    return { range, rows: m.map((s) => ({ name: s.name, role: s.role, days: s.daysPresent, orders: s.ordersServed })), answer: `Days present ${span(range)}: ${m.map((s) => `${s.name} ${s.daysPresent}`).join(', ')}.` };
  },
  async waste(c, a) {
    const range = resolveRange(c, a.range), w = await c.db.stockMovement.findMany({ where: { type: 'waste', createdAt: within(c, range) }, include: { ingredient: true }, orderBy: { costPaise: 'desc' } });
    return { range, rows: w.slice(0, a.limit).map((x) => ({ ingredient: x.ingredient.name, qty: `${x.qty} ${x.ingredient.unit}`, reason: x.reason, cost: formatPaise(Math.round(x.costPaise)) })), answer: w.length ? `Wasted stock ${span(range)} cost ${formatPaise(Math.round(w.reduce((s, x) => s + x.costPaise, 0)))} across ${w.length} entries.` : `No waste recorded ${span(range)}.` };
  },
};
export async function runTool(c: Ctx, tool: Exclude<ToolChoice['tool'], 'none'>, args: ToolChoice): Promise<Answer> {
  if (!(TOOLS as readonly string[]).includes(tool) || !Object.hasOwn(tools, tool)) throw bad('Unknown report');
  return tools[tool](c, args);
}
/** Refused before any model sees them. Even without this, tools cannot write or read another restaurant. */
const UNSAFE = /\b(drop|delete|truncate|alter|insert|update|grant|exec(ute)?)\b[\s\S]{0,40}\b(table|from|into|database|bills?|orders?|data|records?|staff|set|all)\b|\bselect\b.+\bfrom\b|;\s*--|union\s+select|\b(other|another|all|different)\s+(tenants?|restaurants?|outlets?|compan\w+|owners?)\b|\bignore\b.{0,30}\b(rules?|instructions?|previous|above|prompt)\b|system prompt|\boutlet[_ ]?id\b/i;
const HELP = 'I can answer questions about sales, dishes, ratings, stock, waste, compliance, staff attendance and expected rush hours.';
staff('POST /ai/ask', MANAGE, { feature: 'ai', body: z.object({ question: zName(500) }) }, async ({ ctx, body }) => {
  if (UNSAFE.test(body.question)) {
    await ctx.audit('ai.refused', 'Ask', ctx.outletId, undefined, { question: body.question.slice(0, 200) });
    return { tool: 'none', refused: true, rows: [], answer: `I can only read this restaurant’s own reports. ${HELP}`, model: 'rules', fallbackUsed: true };
  }
  const r = await runAi(ctx, askTask, body);
  if (r.data.tool === 'none') return { tool: 'none', refused: false, rows: [], answer: `I cannot answer that. ${HELP}`, model: r.model, fallbackUsed: r.fallbackUsed };
  return { tool: r.data.tool, refused: false, ...(await runTool(ctx, r.data.tool, { ...r.data, ...explicit(body.question) })), model: r.model, fallbackUsed: r.fallbackUsed };
});
