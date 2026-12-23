import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { computeBill } from '@/lib/bill';
import { addDays, financialYear, weekday, zonedTime } from '@/lib/time';
import type { Ctx } from '../ctx';
import { randomToken } from '../crypto';
import { MENU } from './menu-data';

/** Small seeded generator, so the demo's history is the same every time. */
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Average orders per hour on a weekday, 8 am to 10 pm. */
const HOURS: Record<number, number> = { 8: 1.6, 9: 2.2, 10: 1.4, 11: 1.2, 12: 3.4, 13: 5, 14: 3.2, 15: 1.2, 16: 1.3, 17: 1.6, 18: 2.4, 19: 4.6, 20: 5.6, 21: 4.4, 22: 1.6 };
const DOW = [1.35, 0.8, 0.82, 0.9, 1, 1.2, 1.45]; // Sunday first
const isRush = (dow: number, h: number) => [5, 6, 0].includes(dow) && h >= 19 && h < 22;
const BREADS = ['Butter Naan', 'Garlic Naan', 'Tandoori Roti'], GRAVIES = ['Paneer Butter Masala', 'Kadai Paneer', 'Dal Tadka', 'Dal Makhani', 'Butter Chicken', 'Andhra Chicken Curry', 'Mutton Rogan Josh', 'Chana Masala'];

export async function seedHistory(c: Ctx, days: number) {
  const rand = rng(20261224), today = c.today(), outletId = c.outletId;
  const items = await c.db.menuItem.findMany({ include: { variants: { orderBy: { sort: 'asc' } } } });
  const meta = MENU.flatMap((k) => k.items.map((i) => ({ ...i, row: items.find((x) => x.name === i.name)! }))).filter((i) => i.row);
  const tables = await c.db.diningTable.findMany();
  const waiters = await c.db.staff.findMany({ where: { role: 'waiter' } });
  const pick = <T,>(l: T[]) => l[Math.floor(rand() * l.length)];
  const byPop = (hour: number, used: Set<string>) => {
    const ok = meta.filter((m) => !used.has(m.name) && (!m.periods || (hour < 11 && m.periods.includes('breakfast')) || (hour >= 11 && hour < 17 && m.periods.includes('lunch'))) && !(hour < 11 && (GRAVIES.includes(m.name) || m.art === 'rice' && m.name !== 'Upma')));
    let x = rand() * ok.reduce((s, m) => s + m.pop, 0);
    return ok.find((m) => (x -= m.pop) <= 0) ?? ok[0];
  };
  const S: Prisma.TableSessionCreateManyInput[] = [], O: Prisma.OrderCreateManyInput[] = [], I: Prisma.OrderItemCreateManyInput[] = [], T: Prisma.TicketCreateManyInput[] = [];
  const B: Prisma.BillCreateManyInput[] = [], L: Prisma.BillLineCreateManyInput[] = [], P: Prisma.PaymentCreateManyInput[] = [], F: Prisma.FeedbackCreateManyInput[] = [], R: Prisma.ItemRatingCreateManyInput[] = [];
  const seqs = new Map<string, number>();
  const comments: [number, string, string, string[]][] = [[5, 'Biryani was excellent, will come again', 'positive', ['taste']], [5, 'Quick service and tasty food', 'positive', ['taste', 'staff']], [4, 'Good food, a bit crowded', 'positive', ['ambience']], [3, 'Food was okay, had to wait 30 minutes', 'negative', ['delay']], [2, 'Curry was too salty', 'negative', ['taste']], [4, 'Friendly waiter', 'positive', ['staff']], [2, 'Table was sticky when we sat down', 'negative', ['hygiene']]];
  for (let n = days; n >= 1; n--) {
    const day = addDays(today, -n), dow = weekday(day), growth = 1 + (days - n) * 0.0012, fy = financialYear(day);
    const mood = 0.93 + rand() * 0.14;
    const visits: { at: number; hour: number }[] = [];
    for (const [h, avg] of Object.entries(HOURS)) {
      const mean = avg * DOW[dow] * growth * mood * (isRush(dow, +h) ? 1.7 : 1);
      const count = Math.max(0, Math.round(mean + (rand() - 0.5) * 1.6 * Math.sqrt(mean) * 0.75));
      for (let i = 0; i < count; i++) visits.push({ at: +h * 60 + Math.floor(rand() * 60), hour: +h });
    }
    visits.sort((a, b) => a.at - b.at);
    visits.forEach(({ at, hour }, k) => {
      const placedAt = zonedTime(day, at, c.tz), plus = (m: number) => new Date(placedAt.getTime() + m * 60_000);
      const covers = 1 + Math.floor(rand() * 4), sid = randomUUID(), oid = randomUUID(), bid = randomUUID();
      const used = new Set<string>(), chosen = Array.from({ length: Math.min(6, 1 + covers) }, () => { const m = byPop(hour, used); used.add(m.name); return m; });
      if (chosen.some((m) => GRAVIES.includes(m.name)) && !chosen.some((m) => BREADS.includes(m.name)) && rand() < 0.75) { const bread = rand() < 0.6 ? 'Butter Naan' : pick(BREADS); chosen.push(meta.find((m) => m.name === bread)!); }
      const lines = chosen.map((m) => { const v = m.row.variants.length ? m.row.variants[m.art === 'rice' ? (rand() < 0.9 ? 0 : 1) : rand() < 0.35 ? 0 : 1] : null; return { m, v, qty: BREADS.includes(m.name) ? 1 + Math.floor(rand() * 3) : rand() < 0.15 ? 2 : 1, price: v?.pricePaise ?? m.row.pricePaise }; });
      const w = waiters.length ? pick(waiters).id : null, tbl = tables.length ? pick(tables).id : null;
      S.push({ id: sid, outletId, tableId: tbl, token: randomToken(), status: 'closed', covers, waiterStaffId: w, cart: { lines: [] }, openedAt: plus(-5), closedAt: plus(50) });
      O.push({ id: oid, outletId, sessionId: sid, source: rand() < 0.6 ? 'qr' : 'waiter', status: 'CONFIRMED', placedAt, confirmedAt: plus(2), confirmedByStaffId: w });
      for (const l of lines) I.push({ outletId, orderId: oid, menuItemId: l.m.row.id, name: l.m.name, variantId: l.v?.id, variantName: l.v?.name ?? '', addOns: [], qty: l.qty, unitPricePaise: l.price, gstBp: 500, hsn: '996331', createdAt: placedAt });
      T.push({ outletId, orderId: oid, number: k + 1, dayKey: day, status: 'SERVED', createdAt: plus(2), preparingAt: plus(3), readyAt: plus(15), servedAt: plus(17) });
      const { breakup, ...sums } = computeBill(lines.map((l) => ({ amountPaise: l.qty * l.price, gstBp: 500 })));
      const seq = (seqs.get(fy) ?? 0) + 1; seqs.set(fy, seq);
      B.push({ id: bid, outletId, sessionId: sid, status: 'PAID', invoiceNo: `${fy}/${String(seq).padStart(5, '0')}`, fy, seq, ...sums, taxBreakup: breakup as unknown as Prisma.InputJsonValue, issuedAt: plus(45), paidAt: plus(50) });
      for (const l of lines) L.push({ outletId, billId: bid, menuItemId: l.m.row.id, name: `${l.m.name}${l.v ? ` (${l.v.name})` : ''}`, hsn: '996331', qty: l.qty, unitPricePaise: l.price, amountPaise: l.qty * l.price, gstBp: 500 });
      const x = rand();
      P.push({ outletId, billId: bid, method: x < 0.62 ? 'upi' : x < 0.9 ? 'cash' : 'card', status: 'SUCCESS', amountPaise: sums.totalPaise, token: randomToken(), createdAt: plus(50), paidAt: plus(50) });
      if (rand() < 0.2) {
        const fid = randomUUID(), [overall, comment, sentiment, topics] = rand() < 0.35 ? pick(comments) : ([4 + Math.round(rand()), '', '', []] as [number, string, string, string[]]);
        F.push({ id: fid, outletId, billId: bid, token: randomToken(), overall, staffRating: Math.min(5, overall + (rand() < 0.5 ? 1 : 0)), cleanliness: topics.includes('hygiene') ? 2 : 4 + Math.round(rand()), comment, sentiment, topics, createdAt: plus(50), submittedAt: plus(70) });
        for (const l of lines) R.push({ outletId, feedbackId: fid, menuItemId: l.m.row.id, name: l.m.name, rating: Math.max(1, Math.min(5, overall + (rand() < 0.3 ? -1 : 0) + (l.m.name === 'Upma' ? -1 : 0))) });
      }
    });
  }
  const chunks = async <X,>(rows: X[], save: (r: X[]) => Promise<unknown>) => { for (let i = 0; i < rows.length; i += 1000) await save(rows.slice(i, i + 1000)); };
  await c.tx(async (x) => {
    const d = x.db;
    await chunks(S, (data) => d.tableSession.createMany({ data })); await chunks(O, (data) => d.order.createMany({ data })); await chunks(I, (data) => d.orderItem.createMany({ data })); await chunks(T, (data) => d.ticket.createMany({ data }));
    await chunks(B, (data) => d.bill.createMany({ data })); await chunks(L, (data) => d.billLine.createMany({ data })); await chunks(P, (data) => d.payment.createMany({ data })); await chunks(F, (data) => d.feedback.createMany({ data })); await chunks(R, (data) => d.itemRating.createMany({ data }));
    // Live invoices continue after the history, so numbers stay sequential.
    for (const [fy, value] of seqs) await d.counter.upsert({ where: { outletId_key: { outletId, key: `invoice:${fy}` } }, update: { value }, create: { outletId, key: `invoice:${fy}`, value } });
  });
  return { orders: O.length, bills: B.length };
}
