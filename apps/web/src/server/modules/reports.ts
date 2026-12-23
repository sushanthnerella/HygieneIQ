import { fixed2, formatPaise } from '@/lib/money';
import { addDays, dayKey, formatDay, zonedDayStart } from '@/lib/time';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { csvResponse } from '../csv';
import { bad, notFound } from '../errors';
import { fileResponse } from '../files';
import { buildPdf, table } from '../pdf';
import { CASH, MANAGE } from '../roles';
import { zDay } from '../validate';
import { daySummary } from './billing';
import { readiness } from './compliance';
import { stockLevels, expiringBatches } from './inventory';
import { onShiftWaiters } from './alerts';
import { staffMetrics } from './people';

type Cell = string | number;
/** money columns hold paise; they are formatted on the way out. */
interface Report { title: string; head: string[]; money: number[]; rows: Cell[][] }
interface Range { from: string; to: string }
const within = (c: Ctx, r: Range) => ({ gte: zonedDayStart(r.from, c.tz), lt: zonedDayStart(addDays(r.to, 1), c.tz) });
async function soldItems(c: Ctx, r: Range) {
  const lines = await c.db.billLine.groupBy({ by: ['menuItemId'], where: { bill: { paidAt: within(c, r), status: { in: ['PAID', 'REFUNDED'] } } }, _sum: { qty: true, amountPaise: true } });
  const menu = new Map((await c.db.menuItem.findMany({ where: { id: { in: lines.map((l) => l.menuItemId) } }, include: { category: true } })).map((m) => [m.id, m]));
  return lines.map((l) => ({ name: menu.get(l.menuItemId)?.name ?? '?', category: menu.get(l.menuItemId)?.category.name ?? '?', qty: l._sum.qty ?? 0, paise: l._sum.amountPaise ?? 0 })).sort((a, b) => b.paise - a.paise);
}
const REPORTS: Record<string, (c: Ctx, r: Range) => Promise<Report>> = {
  async 'sales-by-day'(c, r) {
    const { bills, refunds } = await daySummary(c, r.from, r.to), rows: Cell[][] = [];
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) { const b = bills.filter((x) => dayKey(x.paidAt!, c.tz) === d); rows.push([d, b.length, b.reduce((s, x) => s + x.totalPaise, 0), b.reduce((s, x) => s + x.discountPaise, 0), refunds.filter((x) => dayKey(x.createdAt, c.tz) === d).reduce((s, x) => s + x.amountPaise, 0)]); }
    return { title: 'Sales by day', head: ['Day', 'Bills', 'Sales', 'Discounts', 'Refunds'], money: [2, 3, 4], rows };
  },
  async 'sales-by-item'(c, r) { return { title: 'Sales by dish', head: ['Dish', 'Category', 'Sold', 'Sales before tax'], money: [3], rows: (await soldItems(c, r)).map((x) => [x.name, x.category, x.qty, x.paise]) }; },
  async 'sales-by-category'(c, r) {
    const m = new Map<string, [number, number]>();
    for (const x of await soldItems(c, r)) { const v = m.get(x.category) ?? [0, 0]; m.set(x.category, [v[0] + x.qty, v[1] + x.paise]); }
    return { title: 'Sales by category', head: ['Category', 'Sold', 'Sales before tax'], money: [2], rows: [...m].map(([k, v]) => [k, ...v]).sort((a, b) => (b[2] as number) - (a[2] as number)) };
  },
  async 'sales-by-payment'(c, r) { const { summary: s } = await daySummary(c, r.from, r.to); return { title: 'Sales by payment method', head: ['Method', 'Received'], money: [1], rows: [...Object.entries(s.byMethod), ['refunded', -s.refundPaise]] as Cell[][] }; },
  async attendance(c, r) { return { title: 'Staff attendance', head: ['Name', 'Role', 'Days present', 'Orders served', 'Seconds to accept an alert'], money: [], rows: (await staffMetrics(c, r.from, r.to)).map((s) => [s.name, s.role, s.daysPresent, s.ordersServed, s.averageAckSec ?? '']) }; },
  async payroll(c, r) {
    const runs = await c.db.payrollRun.findMany({ where: { month: { gte: r.from.slice(0, 7), lte: r.to.slice(0, 7) } }, include: { payslips: { include: { staff: true } } }, orderBy: { month: 'asc' } });
    type B = { payableDays: number; basePaise: number; overtimePaise: number; advancePaise: number; deductions: { paise: number }[] };
    return { title: 'Payroll register (estimate, verify with CA)', head: ['Month', 'Name', 'Payable days', 'Salary', 'Overtime', 'Advance', 'Statutory', 'Net pay', 'Status'], money: [3, 4, 5, 6, 7], rows: runs.flatMap((p) => p.payslips.map((s) => { const b = s.breakdown as unknown as B; return [p.month, s.staff.name, b.payableDays, b.basePaise, b.overtimePaise, b.advancePaise, b.deductions.reduce((x, d) => x + d.paise, 0), s.netPaise, p.status]; })) };
  },
  async wastage(c, r) { return { title: 'Wastage', head: ['Day', 'Ingredient', 'Quantity', 'Reason', 'Cost'], money: [4], rows: (await c.db.stockMovement.findMany({ where: { type: 'waste', createdAt: within(c, r) }, include: { ingredient: true }, orderBy: { createdAt: 'asc' } })).map((m) => [dayKey(m.createdAt, c.tz), m.ingredient.name, `${m.qty} ${m.ingredient.unit}`, m.reason, Math.round(m.costPaise)]) }; },
  async feedback(c, r) { return { title: 'Customer feedback', head: ['Day', 'Overall', 'Service', 'Cleanliness', 'Mood', 'Topics', 'Comment'], money: [], rows: (await c.db.feedback.findMany({ where: { submittedAt: within(c, r) }, orderBy: { submittedAt: 'asc' } })).map((f) => [dayKey(f.submittedAt!, c.tz), f.overall ?? '', f.staffRating ?? '', f.cleanliness ?? '', f.comment ? f.sentiment : '', (f.topics as string[]).join(' '), f.comment]) }; },
  /** CAM-08: how long tables are used, and how long they wait to be cleaned. */
  async 'table-times'(c, r) {
    const [tables, sessions, ch] = await Promise.all([c.db.diningTable.findMany({ orderBy: { number: 'asc' } }), c.db.tableSession.findMany({ where: { status: 'closed', closedAt: within(c, r), tableId: { not: null } }, select: { tableId: true, openedAt: true, closedAt: true } }), c.db.tableStateChange.findMany({ where: { createdAt: within(c, r) }, orderBy: { createdAt: 'asc' } })]);
    const avg = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length / 60_000) : '');
    return { title: 'Table times', head: ['Table', 'Parties', 'Average dining minutes', 'Average minutes until cleaned'], money: [], rows: tables.map((t) => {
      const s = sessions.filter((x) => x.tableId === t.id), delays: number[] = []; let since: number | null = null;
      for (const x of ch.filter((y) => y.tableId === t.id)) { if (x.toState === 'vacated_needs_cleaning') since = x.createdAt.getTime(); else if (x.toState === 'vacant_clean' && since) { delays.push(x.createdAt.getTime() - since); since = null; } else if (x.toState === 'occupied') since = null; }
      return [t.number, s.length, avg(s.map((x) => x.closedAt!.getTime() - x.openedAt.getTime())), avg(delays)];
    }) };
  },
};
staff('GET /reports/:name', MANAGE, {}, async ({ ctx, params, query }) => {
  const [, name, ext] = params.name.match(/^([a-z-]+?)(?:\.(csv|pdf))?$/) ?? [];
  if (!name || !Object.hasOwn(REPORTS, name)) throw notFound('No such report');
  const to = zDay.parse(query.get('to') ?? ctx.today()), from = zDay.parse(query.get('from') ?? addDays(to, -29));
  if (from > to) throw bad('The end date is before the start date');
  const r = await REPORTS[name](ctx, { from, to });
  if (ext === 'csv') return csvResponse(`${name}-${from}-to-${to}.csv`, r.head, r.rows.map((x) => x.map((v, i) => (r.money.includes(i) ? fixed2(v as number) : v))));
  if (ext === 'pdf') {
    const w = 515 / r.head.length;
    return fileResponse(await buildPdf((d) => {
      d.font('B').fontSize(16).text(r.title).font('R').fontSize(9).text(`${ctx.outlet.name}, ${formatDay(from)} to ${formatDay(to)}`).moveDown();
      table(d, r.head.map((head, i) => ({ head, width: w, align: r.money.includes(i) ? 'right' as const : 'left' as const, get: (x: Cell[]) => (r.money.includes(i) ? fixed2(x[i] as number) : String(x[i])) })), r.rows, 8);
    }), 'application/pdf', `${name}-${from}-to-${to}.pdf`, 'no-store');
  }
  return { ...r, from, to };
});

staff('GET /dashboard', CASH, {}, async ({ ctx: c }) => {
  const day = c.today(), range = within(c, { from: day, to: day }), boss = c.actor!.role !== 'cashier';
  const [{ summary: s }, orders, tables, pending, late, waiters, att, fb, covers, tasks] = await Promise.all([
    daySummary(c, day), c.db.order.count({ where: { status: { not: 'CANCELLED' }, placedAt: range } }), c.db.diningTable.groupBy({ by: ['state'], where: { active: true }, _count: true }), c.db.order.count({ where: { status: 'PENDING_CONFIRMATION' } }),
    c.db.ticket.count({ where: { status: { in: ['NEW', 'PREPARING'] }, createdAt: { lt: c.inSec(-60 * c.settings.kdsSlaMin) } } }), onShiftWaiters(c), c.db.attendance.count({ where: { dayKey: day, checkInAt: { not: null }, checkOutAt: null } }),
    c.db.feedback.findMany({ where: { submittedAt: { gte: zonedDayStart(addDays(day, -6), c.tz) } }, select: { overall: true, comment: true, sentiment: true, submittedAt: true }, orderBy: { submittedAt: 'desc' } }),
    c.db.tableSession.aggregate({ where: { openedAt: range, orders: { some: {} } }, _sum: { covers: true } }), c.db.task.count({ where: { status: 'open' } }),
  ]);
  const ratings = await c.db.itemRating.groupBy({ by: ['name'], where: { rating: { not: null }, feedback: { submittedAt: { gte: zonedDayStart(addDays(day, -29), c.tz) } } }, _avg: { rating: true }, _count: true });
  const rated = ratings.filter((r) => r._count >= 3).map((r) => ({ name: r.name, avg: r._avg.rating!, n: r._count })).sort((a, b) => b.avg - a.avg);
  const stock = c.features.inventory ? await stockLevels(c) : [], soon = c.features.inventory ? (await expiringBatches(c, 200)).filter((b) => b.daysLeft <= c.settings.expiryAlertDays) : [];
  return {
    day, today: { salesPaise: s.netPaise, bills: s.bills, orders, covers: covers._sum.covers ?? 0, averageBillPaise: s.bills ? Math.round(s.grossPaise / s.bills) : 0, averageLabel: formatPaise(s.bills ? Math.round(s.grossPaise / s.bills) : 0) },
    tables: Object.fromEntries(tables.map((t) => [t.state, t._count])), pendingOrders: pending, kitchenLate: late, staffOnShift: att, waitersOnShift: waiters.length,
    ratings: { avg: fb.length ? fb.reduce((x, f) => x + (f.overall ?? 0), 0) / fb.length : null, n: fb.length, top: rated.slice(0, 3), bottom: rated.slice(-3).reverse(), complaints: fb.filter((f) => f.sentiment === 'negative' && f.comment).slice(0, 4) },
    lowStock: stock.filter((i) => i.low).map((i) => i.name), expiring: soon.slice(0, 6).map((b) => ({ name: b.name, batchNo: b.batchNo, daysLeft: b.daysLeft })),
    readiness: boss && c.features.compliance ? await readiness(c).then((r) => ({ score: r.score, reasons: r.reasons.slice(0, 4) })) : null, openTasks: tasks,
  };
});
