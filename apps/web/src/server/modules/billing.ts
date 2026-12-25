import QRCode from 'qrcode';
import { z } from 'zod';
import type { Bill, Payment, TableSession } from '@prisma/client';
import { computeBill, splitEqually, allocate, type TaxRow } from '@/lib/bill';
import { bp, fixed2, formatPaise } from '@/lib/money';
import { addDays, dayKey, financialYear, formatDateTime, formatDay, zonedDayStart } from '@/lib/time';
import { json, open, rateLimit, staff } from '../api/router';
import type { CustomerCtx } from '../api/access';
import { ctxFor, type Ctx } from '../ctx';
import { hmac, randomToken, safeEqual } from '../crypto';
import { csvResponse } from '../csv';
import { prisma } from '../db';
import { bad, conflict, forbidden, must, notFound } from '../errors';
import { fileResponse } from '../files';
import { sendMessage } from '../messaging';
import { whatsappOn } from '../messaging/adapters';
import { canPayOnline, gateway, upiLink, verifyRazorpay } from '../payments';
import { buildPdf, heading, table } from '../pdf';
import { CASH, FLOOR, MANAGE, OWNER } from '../roles';
import { zDay, zName, zPaise, zPhone } from '../validate';
import { raiseAlert, resolveAlerts } from './alerts';
import { hooks, managerApproval, nextNumber, attachCustomer } from './orders';
import { baseUrl } from './outlet';
import { setTableState } from './table-state';

const withAll = { lines: true, payments: { orderBy: { createdAt: 'asc' as const } }, refunds: true, session: { include: { table: true, customer: true } } };
type FullBill = NonNullable<Awaited<ReturnType<typeof loadBill>>>;
const loadBill = (c: Ctx, id: string) => c.db.bill.findUnique({ where: { id }, include: withAll });
const paidOf = (b: { payments: Payment[] }) => b.payments.filter((p) => p.status === 'SUCCESS').reduce((s, p) => s + p.amountPaise, 0);

/** Extra discounts (coupons) resolve through this hook so marketing stays separate. */
export const couponHooks: {
  resolve?: (c: Ctx, code: string, subtotalPaise: number) => Promise<{ couponId: string; discountPaise: number; reason: string }>;
  redeemed?: (c: Ctx, b: Bill) => Promise<void>;
} = {};
export const paidHooks: ((c: Ctx, b: FullBill) => Promise<void>)[] = [];

async function cancelBill(c: Ctx, b: { id: string; invoiceNo: string; payments: Payment[] }, reason: string) {
  if (paidOf(b)) throw conflict('Part of this bill is already paid, so it cannot change');
  await c.db.payment.updateMany({ where: { billId: b.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  // The number is never reused: the cancelled invoice stays in the ledger.
  await c.db.bill.update({ where: { id: b.id }, data: { status: 'CANCELLED', cancelledAt: c.now(), cancelReason: reason } });
  await c.audit('bill.cancel', 'Bill', b.id, { invoiceNo: b.invoiceNo }, { reason });
}
const issuedFor = (c: Ctx, sessionId: string) => c.db.bill.findFirst({ where: { sessionId, status: 'ISSUED' }, include: withAll });
hooks.beforeNewItems.push(async (c, s) => {
  const b = await issuedFor(c, s.id);
  if (b) { await cancelBill(c, b, 'Order changed after billing'); c.emit({ type: 'bill', sessionId: s.id }); }
});

const zDiscount = z.object({ kind: z.enum(['percent', 'flat']), value: z.number().int().min(1).max(100_000_000), reason: zName(200) });
const zBill = z.object({ discount: zDiscount.optional(), couponCode: z.string().trim().toUpperCase().max(30).optional(), serviceCharge: z.boolean().optional(), pin: z.string().max(10).optional() });

/** What the guests really owe for: confirmed orders, without cancelled items. */
const billable = <I extends { status: string }>(orders: { status: string; items: I[] }[]) => orders.filter((x) => x.status === 'CONFIRMED').flatMap((x) => x.items).filter((i) => i.status === 'active');
const sumOf = (items: { qty: number; unitPricePaise: number }[]) => items.reduce((x, i) => x + i.qty * i.unitPricePaise, 0);
function needsApproval(c: Ctx, d: z.infer<typeof zDiscount>, subtotal: number) {
  return (d.kind === 'percent' ? d.value : subtotal ? (d.value / subtotal) * 10_000 : 0) > c.settings.discountApprovalBp;
}
export async function issueBill(c: Ctx, sessionId: string, o: z.infer<typeof zBill>, approvedBy: string | null) {
  const s = must(await c.db.tableSession.update({ where: { id: sessionId }, data: { status: { set: 'billing' } }, include: { orders: { include: { items: true } } } }));
  if (s.closedAt) throw conflict('This bill is already closed');
  if (s.orders.some((x) => x.status === 'PENDING_CONFIRMATION')) throw conflict('Confirm or reject the waiting order first');
  const items = billable(s.orders);
  if (!items.length) throw bad('There is nothing to bill yet');
  const old = await issuedFor(c, s.id);
  if (old && !o.discount && !o.couponCode && o.serviceCharge === undefined) return old;
  if (old) await cancelBill(c, old, 'Bill revised');

  const lines = new Map<string, { menuItemId: string; name: string; hsn: string; qty: number; unitPricePaise: number; amountPaise: number; gstBp: number }>();
  for (const i of items) {
    const extras = (i.addOns as { name: string }[]).map((a) => a.name);
    const name = `${i.name}${i.variantName ? ` (${i.variantName})` : ''}${extras.length ? ` + ${extras.join(', ')}` : ''}`;
    const k = `${i.menuItemId}|${name}|${i.unitPricePaise}|${i.gstBp}`;
    const l = lines.get(k) ?? { menuItemId: i.menuItemId, name, hsn: i.hsn, qty: 0, unitPricePaise: i.unitPricePaise, amountPaise: 0, gstBp: i.gstBp };
    l.qty += i.qty; l.amountPaise += i.qty * i.unitPricePaise;
    lines.set(k, l);
  }
  const all = [...lines.values()];
  const subtotal = all.reduce((x, l) => x + l.amountPaise, 0);
  let discountPaise = 0, discountReason = '', couponId: string | null = null;
  // Checked again here, on the amount being billed, in case the order changed since the PIN was typed.
  if (o.discount && !approvedBy && needsApproval(c, o.discount, subtotal)) throw forbidden('A manager PIN is needed for this');
  if (o.discount) { discountPaise = o.discount.kind === 'percent' ? bp(subtotal, o.discount.value) : o.discount.value; discountReason = o.discount.reason; }
  if (o.couponCode) {
    if (!couponHooks.resolve) throw bad('Coupons are not available');
    const cp = await couponHooks.resolve(c, o.couponCode, subtotal);
    discountPaise += cp.discountPaise; couponId = cp.couponId; discountReason = [discountReason, cp.reason].filter(Boolean).join('; ');
  }
  // Changing one thing on a bill keeps the rest of it: the items are the same, or the old bill would already be gone.
  if (old && !o.discount && !o.couponCode) { discountPaise = old.discountPaise; discountReason = old.discountReason; couponId = old.couponId; }
  const serviceCharge = o.serviceCharge ?? !(old && !old.serviceChargePaise);
  const { breakup, ...sums } = computeBill(all, { discountPaise, serviceChargeBp: serviceCharge ? c.settings.serviceChargeBp : 0 });
  const day = c.today();
  const fy = financialYear(day);
  const seq = await nextNumber(c, `invoice:${fy}`);
  const b = await c.db.bill.create({
    data: { outletId: c.outletId, sessionId: s.id, invoiceNo: `${fy}/${String(seq).padStart(5, '0')}`, fy, seq, ...sums, discountReason, couponId, taxBreakup: breakup as unknown as object, issuedAt: c.now(), lines: { create: all.map((l) => ({ ...l, outletId: c.outletId })) } },
  });
  if (o.discount || o.couponCode) await c.audit('bill.discount', 'Bill', b.id, { subtotalPaise: subtotal }, { discountPaise: sums.discountPaise, reason: discountReason, approvedBy: approvedBy ?? c.actor?.name });
  await resolveAlerts(c, { sessionId: s.id, kind: 'request_bill' });
  c.emit({ type: 'bill', sessionId: s.id });
  return (await loadBill(c, b.id))!;
}
staff('POST /sessions/:id/bill', FLOOR, { body: zBill }, async ({ ctx, params, body }) => {
  const s = must(await ctx.db.tableSession.findUnique({ where: { id: params.id }, include: { orders: { include: { items: true } } } }), 'Session not found');
  const approvedBy = body.discount && needsApproval(ctx, body.discount, sumOf(billable(s.orders))) ? await managerApproval(ctx, body.pin) : null;
  return ctx.tx((c) => issueBill(c, params.id, body, approvedBy));
});

// ---------- What people see ----------
export const billToken = (c: Ctx, id: string) => `${id}~${hmac(c.outlet.qrSecret, `bill:${id}`).slice(0, 24)}`;
export const billUrl = (c: Ctx, id: string) => `${baseUrl()}/b/${billToken(c, id)}`;
async function billView(c: Ctx, b: FullBill) {
  const o = c.outlet;
  const fb = await c.db.feedback.findUnique({ where: { billId: b.id } });
  return {
    outlet: { name: o.name, address: [o.address, o.city, o.state].filter(Boolean).join(', '), gstin: o.gstin, fssaiNo: o.fssaiNo, phone: o.phone, stateCode: o.stateCode, timezone: o.timezone },
    bill: {
      id: b.id, invoiceNo: b.invoiceNo, status: b.status, issuedAt: b.issuedAt, paidAt: b.paidAt, table: b.session.table?.number ?? null, label: b.session.label,
      lines: b.lines.map(({ id, name, hsn, qty, unitPricePaise, amountPaise, gstBp }) => ({ id, name, hsn, qty, unitPricePaise, amountPaise, gstBp })),
      subtotalPaise: b.subtotalPaise, discountPaise: b.discountPaise, discountReason: b.discountReason, serviceChargePaise: b.serviceChargePaise, taxablePaise: b.taxablePaise, cgstPaise: b.cgstPaise, sgstPaise: b.sgstPaise,
      roundOffPaise: b.roundOffPaise, totalPaise: b.totalPaise, taxBreakup: b.taxBreakup as unknown as TaxRow[], paidPaise: paidOf(b),
      payments: b.payments.filter((p) => p.status !== 'CANCELLED').map((p) => ({ id: p.id, token: p.token, method: p.method, status: p.status, amountPaise: p.amountPaise, label: p.label })),
    },
    feedbackUrl: fb ? `${baseUrl()}/f/${fb.token}` : null, publicToken: billToken(c, b.id),
    payMode: gateway().name, canPayOnline: canPayOnline(o), whatsapp: whatsappOn(),
  };
}
export function billPdf(c: Ctx, b: FullBill): Promise<Buffer> {
  const o = c.outlet;
  return buildPdf((d) => {
    const w = d.page.width - 24;
    const line = (l: string, r: string, f = 'R') => { const y = d.y; d.font(f).text(l, 12, y, { width: w * 0.68 }); const y2 = d.y; d.text(r, 12, y, { width: w, align: 'right' }); d.y = Math.max(y2, d.y); };
    const rule = () => d.moveDown(0.3).moveTo(12, d.y).lineTo(12 + w, d.y).lineWidth(0.5).stroke().moveDown(0.4);
    d.font('B').fontSize(13).text(o.name, { align: 'center' }).font('R').fontSize(8);
    for (const x of [[o.address, o.city, o.state].filter(Boolean).join(', '), o.phone, o.gstin && `GSTIN ${o.gstin}`, o.fssaiNo && `FSSAI ${o.fssaiNo}`].filter(Boolean)) d.text(String(x), { align: 'center' });
    d.moveDown(0.4).font('B').fontSize(10).text(b.status === 'REFUNDED' ? 'REFUNDED INVOICE' : 'TAX INVOICE', { align: 'center' }).font('R').fontSize(8);
    rule();
    line(`Invoice ${b.invoiceNo}`, b.session.table ? `Table ${b.session.table.number}` : b.session.label);
    line(formatDateTime(b.issuedAt, o.timezone), b.status === 'PAID' ? 'PAID' : b.status === 'ISSUED' ? 'To pay' : b.status);
    if (o.stateCode) line(`Place of supply: ${o.state} (${o.stateCode})`, '');
    rule();
    for (const l of b.lines) { line(l.name, fixed2(l.amountPaise), 'B'); d.font('R').fillColor('#444444').text(`${l.qty} x ${fixed2(l.unitPricePaise)}   SAC ${l.hsn}   GST ${l.gstBp / 100}%`, 12).fillColor('black'); }
    rule();
    line('Subtotal', fixed2(b.subtotalPaise));
    if (b.discountPaise) line(`Discount (${b.discountReason})`, `-${fixed2(b.discountPaise)}`);
    if (b.serviceChargePaise) line('Service charge (optional)', fixed2(b.serviceChargePaise));
    line('Taxable value', fixed2(b.taxablePaise));
    for (const r of b.taxBreakup as unknown as TaxRow[]) { line(`CGST ${r.gstBp / 200}% on ${fixed2(r.taxablePaise)}`, fixed2(r.cgstPaise)); line(`SGST ${r.gstBp / 200}% on ${fixed2(r.taxablePaise)}`, fixed2(r.sgstPaise)); }
    if (b.roundOffPaise) line('Round off', fixed2(b.roundOffPaise));
    d.fontSize(11); line('Total', formatPaise(b.totalPaise), 'B'); d.fontSize(8);
    rule();
    d.font('R').text('Thank you. Please visit again.', 12, d.y, { width: w, align: 'center' });
  }, { size: [250, 330 + b.lines.length * 28 + (b.taxBreakup as unknown[]).length * 22], margin: 12 });
}
staff('GET /bills', CASH, {}, async ({ ctx, query }) => {
  const day = zDay.catch(ctx.workDay()).parse(query.get('day'));
  return {
    day, bills: await ctx.db.bill.findMany({ where: { issuedAt: ctx.dayRange(day) }, orderBy: { seq: 'desc' }, include: { payments: true, session: { include: { table: true } } } }),
  };
});
staff('GET /bills/:id', FLOOR, {}, async ({ ctx, params }) => billView(ctx, must(await loadBill(ctx, params.id), 'Bill not found')));
staff('GET /bills/:id/print.pdf', FLOOR, {}, async ({ ctx, params }) => {
  const b = must(await loadBill(ctx, params.id), 'Bill not found');
  await ctx.db.bill.update({ where: { id: b.id }, data: { reprints: { increment: 1 } } });
  await ctx.audit('bill.print', 'Bill', b.id, undefined, { invoiceNo: b.invoiceNo, copy: b.reprints + 1 });
  return fileResponse(await billPdf(ctx, b), 'application/pdf', `bill-${b.invoiceNo}.pdf`, 'no-store');
});
const needWhatsapp = () => { if (!whatsappOn()) throw conflict('WhatsApp is not connected yet, so this cannot be sent', 'no_whatsapp'); };
async function sendBill(c: Ctx, b: FullBill, phone: string, name = '') {
  await sendMessage(c, { channel: 'whatsapp', type: 'bill', to: phone, toName: name, link: billUrl(c, b.id), vars: { restaurant: c.outlet.name, invoice: b.invoiceNo, total: formatPaise(b.totalPaise), link: billUrl(c, b.id) }, payload: { billId: b.id, pdf: `${baseUrl()}/api/public/bill/${billToken(c, b.id)}.pdf` } });
}
staff('POST /bills/:id/send', FLOOR, { body: z.object({ phone: zPhone }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  needWhatsapp();
  const b = must(await loadBill(c, params.id), 'Bill not found');
  await attachCustomer(c, b.sessionId, { phone: body.phone, marketing: false });
  await sendBill(c, b, body.phone);
}));
open('GET /public/bill/:token', 'public', { rate: { max: 120, windowSec: 60 } }, async ({ params }) => {
  const pdf = params.token.endsWith('.pdf');
  const [id, sig] = params.token.replace(/\.pdf$/, '').split('~');
  const row = await prisma.bill.findUnique({ where: { id }, select: { outletId: true } });
  if (!row) throw notFound('Bill not found');
  const c = await ctxFor(row.outletId);
  if (!safeEqual(billToken(c, id), `${id}~${sig}`)) throw notFound('Bill not found');
  const b = must(await loadBill(c, id));
  return pdf ? fileResponse(await billPdf(c, b), 'application/pdf', `bill-${b.invoiceNo}.pdf`, 'no-store') : billView(c, b);
});

// ---------- Paying ----------
const latestBill = async (c: Ctx, s: TableSession) => c.db.bill.findFirst({ where: { sessionId: s.id, status: { not: 'CANCELLED' } }, orderBy: { issuedAt: 'desc' }, include: withAll });
open<undefined, CustomerCtx>('GET /c/bill', 'customer', {}, async ({ ctx: { c, session } }) => {
  const b = await latestBill(c, session);
  return b ? billView(c, b) : json({ bill: null });
});
/** Diners can open their own bill once everything they ordered is confirmed. */
open<undefined, CustomerCtx>('POST /c/bill', 'customer', {}, async ({ ctx: { c, session } }) => billView(c, await c.tx((x) => issueBill(x, session.id, {}, null))));
const zWa = z.object({ phone: zPhone, marketing: z.boolean().default(false) });
open<typeof zWa, CustomerCtx>('POST /c/bill/whatsapp', 'customer', { body: zWa }, async ({ ctx, body }) => {
  await rateLimit(`wa ${ctx.session.id}`, 3, 300);
  needWhatsapp();
  await ctx.c.tx(async (c) => {
    const b = must(await latestBill(c, ctx.session), 'Your bill is not ready yet');
    await attachCustomer(c, ctx.session.id, body);
    await sendBill(c, b, body.phone);
  });
});
const isShare = (p: Payment) => p.method === 'split' && ['PENDING', 'FAILED'].includes(p.status);
/** Starts a payment for whatever is still owed, replacing earlier unfinished attempts. */
async function startPayment(c0: Ctx, billId: string, amount?: number, label = '') {
  if (!canPayOnline(c0.outlet)) throw conflict('This restaurant does not take UPI here. Please pay your waiter.', 'no_upi');
  const p = await c0.tx(async (c) => {
    const b = must(await loadBill(c, billId), 'Bill not found');
    if (b.status !== 'ISSUED') throw conflict(b.status === 'PAID' ? 'This bill is already paid' : 'This bill was replaced. Reload to see the new one.');
    if (b.payments.some(isShare)) throw conflict('This bill is being paid in shares. Pay your share instead.', 'split');
    await c.db.payment.updateMany({ where: { billId, status: 'PENDING', method: 'upi' }, data: { status: 'CANCELLED' } });
    return c.db.payment.create({ data: { outletId: c.outletId, billId, method: 'upi', amountPaise: amount ?? b.totalPaise - paidOf(b), token: randomToken(), label, provider: gateway().name, createdAt: c.now() } });
  });
  return linkFor(c0, p);
}
/** Gateway calls happen outside the transaction so a slow provider cannot hold the database. */
async function linkFor(c: Ctx, p: Payment) {
  const l = await gateway().createLink(p, c.outlet, baseUrl());
  const u = await c.db.payment.update({ where: { id: p.id }, data: { payUrl: l.payUrl, providerRef: l.ref } });
  return { id: u.id, token: u.token, payUrl: u.payUrl, amountPaise: u.amountPaise, upiLink: upiLink(c.outlet, u, `Bill ${u.id.slice(-6)}`) };
}
open<undefined, CustomerCtx>('POST /c/bill/pay', 'customer', {}, async ({ ctx }) => {
  await rateLimit(`pay ${ctx.session.id}`, 20, 60);
  const b = must(await issuedFor(ctx.c, ctx.session.id), 'Your bill is not ready yet');
  return startPayment(ctx.c, b.id);
});
staff('POST /bills/:id/upi', FLOOR, {}, ({ ctx, params }) => startPayment(ctx, params.id));

/** Records money received. Safe to call twice for the same payment. */
export async function settlePayment(ctx: Ctx, paymentId: string, method?: string, ref?: string) {
  await ctx.tx(async (c) => {
    const claimed = await c.db.payment.updateMany({ where: { id: paymentId, status: { in: ['PENDING', 'FAILED', 'CANCELLED'] } }, data: { status: 'SUCCESS', paidAt: c.now(), ...(method ? { method } : {}), ...(ref ? { providerRef: ref } : {}) } });
    if (!claimed.count) return;
    const p = await c.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const b = must(await loadBill(c, p.billId));
    if (b.status !== 'ISSUED') {
      await raiseAlert(c, { kind: 'payment_problem', title: `Payment of ${formatPaise(p.amountPaise)} arrived for a ${b.status.toLowerCase()} bill (${b.invoiceNo}). Refund it.`, targetRole: 'manager', priority: 'high', sessionId: b.sessionId });
      return;
    }
    // A gateway can still deliver a payment for a link that was opened before the bill was split or paid another way.
    const extra = paidOf(b) - b.totalPaise;
    if (extra > 0) await raiseAlert(c, { kind: 'payment_problem', title: `${formatPaise(extra)} too much was paid on bill ${b.invoiceNo}. Give it back to the guest.`, targetRole: 'manager', priority: 'high', sessionId: b.sessionId });
    if (extra >= 0) await closeBill(c, b);
    c.emit({ type: 'bill', sessionId: b.sessionId });
  });
}
async function closeBill(c: Ctx, b: FullBill) {
  await c.db.payment.updateMany({ where: { billId: b.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED' } });
  const paid = await c.db.bill.update({ where: { id: b.id }, data: { status: 'PAID', paidAt: c.now() } });
  await c.db.tableSession.update({ where: { id: b.sessionId }, data: { status: 'closed', closedAt: c.now() } });
  await resolveAlerts(c, { sessionId: b.sessionId });
  if (b.session.tableId) await setTableState(c, b.session.tableId, 'vacated_needs_cleaning', 'pos');
  if (b.session.customerId) await c.db.customer.update({ where: { id: b.session.customerId }, data: { visits: { increment: 1 }, lastVisitAt: c.now() } });
  if (b.couponId) await couponHooks.redeemed?.(c, paid);
  const cu = b.session.customer;
  // "We will send your bill to ..." on the guest's phone. Not sent twice if they already asked for it.
  if (cu?.consentTransactional && !(await c.db.message.findFirst({ where: { type: 'bill', recipient: cu.phone, link: billUrl(c, b.id) } }))) await sendBill(c, b, cu.phone, cu.name);
  for (const h of paidHooks) await h(c, b);
  c.emit({ type: 'bill', sessionId: b.sessionId });
}
staff('POST /bills/:id/pay', FLOOR, { body: z.object({ method: z.enum(['cash', 'card', 'upi']) }) }, async ({ ctx, params, body }) => {
  await ctx.tx(async (c) => {
    const b = must(await loadBill(c, params.id), 'Bill not found');
    if (b.status !== 'ISSUED') throw conflict(b.status === 'PAID' ? 'This bill is already paid' : 'This bill is no longer active');
    const due = b.totalPaise - paidOf(b);
    // The guest is looking at this payment on their phone: confirm that one, so their screen says "received".
    const shown = body.method === 'upi' ? b.payments.find((p) => p.provider === 'direct' && p.status === 'PENDING' && p.method === 'upi' && p.amountPaise === due) : undefined;
    await c.db.payment.updateMany({ where: { billId: b.id, status: 'PENDING', id: { not: shown?.id } }, data: { status: 'CANCELLED' } });
    const x = shown ?? await c.db.payment.create({ data: { outletId: c.outletId, billId: b.id, method: body.method, amountPaise: due, token: randomToken(), provider: 'manual', createdAt: c.now() } });
    await c.audit('bill.payment', 'Bill', b.id, undefined, { method: body.method, amountPaise: x.amountPaise, invoiceNo: b.invoiceNo });
    // In the same transaction as the check above. Done separately, a double tap fitted in between and the bill was paid twice.
    await settlePayment(c, x.id);
  });
});
staff('POST /bills/:id/split', FLOOR, { body: z.discriminatedUnion('mode', [z.object({ mode: z.literal('equal'), ways: z.number().int().min(2).max(20) }), z.object({ mode: z.literal('items'), groups: z.array(z.array(z.string()).min(1)).min(2).max(20) })]) }, async ({ ctx, params, body }) => {
  const ps = await ctx.tx(async (c) => {
    const b = must(await loadBill(c, params.id), 'Bill not found');
    if (b.status !== 'ISSUED') throw conflict('This bill is no longer open');
    if (paidOf(b)) throw conflict('Part of this bill is already paid');
    let parts: { amount: number; label: string }[];
    if (body.mode === 'equal') parts = splitEqually(b.totalPaise, body.ways).map((amount, i) => ({ amount, label: `Share ${i + 1} of ${body.ways}` }));
    else {
      const ids = body.groups.flat();
      if (new Set(ids).size !== ids.length || ids.length !== b.lines.length || !ids.every((i) => b.lines.some((l) => l.id === i))) throw bad('Put every item in exactly one group');
      // Tax, discount and rounding follow each group's share of the items.
      const amounts = allocate(b.totalPaise, body.groups.map((g) => g.reduce((s, i) => s + b.lines.find((l) => l.id === i)!.amountPaise, 0)));
      parts = body.groups.map((g, i) => ({ amount: amounts[i], label: g.map((x) => b.lines.find((l) => l.id === x)!.name).join(', ').slice(0, 120) }));
    }
    await c.db.payment.updateMany({ where: { billId: b.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    const out = [];
    for (const p of parts) out.push(await c.db.payment.create({ data: { outletId: c.outletId, billId: b.id, method: 'split', amountPaise: p.amount, label: p.label, token: randomToken(), provider: gateway().name, createdAt: c.now() } }));
    c.emit({ type: 'bill', sessionId: b.sessionId });
    return out;
  });
  const payments = [];
  for (const p of ps) payments.push(await linkFor(ctx, p));
  return { payments };
});
staff('POST /payments/:id/collect', FLOOR, { body: z.object({ method: z.enum(['cash', 'card', 'upi']) }) }, async ({ ctx, params, body }) => {
  const p = must(await ctx.db.payment.findUnique({ where: { id: params.id } }), 'Payment not found');
  if (!isShare(p)) throw conflict('This share is already settled');
  await settlePayment(ctx, p.id, body.method);
  await ctx.audit('bill.payment', 'Bill', p.billId, undefined, { method: body.method, amountPaise: p.amountPaise, label: p.label });
});

async function publicPayment(token: string) {
  const p = must(await prisma.payment.findUnique({ where: { token } }), 'Payment not found');
  return { c: await ctxFor(p.outletId), p };
}
open('GET /public/pay/:token', 'public', { rate: { max: 120, windowSec: 60 } }, async ({ params }) => {
  const { c, p } = await publicPayment(params.token);
  const fb = await c.db.feedback.findUnique({ where: { billId: p.billId } });
  return { status: p.status, amountPaise: p.amountPaise, label: p.label, provider: p.provider, outlet: { name: c.outlet.name, upiVpa: c.outlet.upiVpa || (p.provider === 'mock' ? 'demo@upi' : '') }, payUrl: p.payUrl, upiLink: upiLink(c.outlet, p, 'Restaurant bill'), feedbackUrl: fb ? `${baseUrl()}/f/${fb.token}` : null, billUrl: billUrl(c, p.billId) };
});
open('GET /public/pay/:token/qr.png', 'public', { rate: { max: 60, windowSec: 60 } }, async ({ params }) => {
  const { c, p } = await publicPayment(params.token), link = upiLink(c.outlet, p, 'Restaurant bill');
  if (!link) throw notFound('This restaurant has no UPI ID');
  return fileResponse(await QRCode.toBuffer(link, { width: 360, margin: 1 }), 'image/png', undefined, 'no-store');
});
/** Mock UPI screen's buttons. Refused for payments created by a real gateway. */
open('POST /public/pay/:token', 'public', { body: z.object({ result: z.enum(['success', 'failure']) }), rate: { max: 60, windowSec: 60 } }, async ({ params, body }) => {
  const { c, p } = await publicPayment(params.token);
  if (p.provider !== 'mock' || gateway().name !== 'mock') throw forbidden('Only the restaurant or its payment gateway can confirm this payment');
  if (p.status === 'SUCCESS') return { status: 'SUCCESS' };
  if (p.status === 'CANCELLED') throw conflict('This payment link was replaced by a newer one');
  if (body.result === 'failure') { await c.db.payment.update({ where: { id: p.id }, data: { status: 'FAILED' } }); return { status: 'FAILED' }; }
  await settlePayment(c, p.id, 'upi', `mockupi-${p.id.slice(-8)}`);
  return { status: 'SUCCESS' };
});
open('POST /webhooks/razorpay', 'public', {}, async ({ req, body }) => {
  const raw = body as unknown as string;
  if (!verifyRazorpay(raw, req.headers.get('x-razorpay-signature') ?? '')) throw forbidden('Bad signature');
  type Hook = { event: string; payload: { payment_link?: { entity: { reference_id: string; amount_paid: number } }; payment?: { entity: { id: string } } } };
  const h = JSON.parse(raw) as Hook;
  const link = h.payload.payment_link?.entity;
  if (h.event !== 'payment_link.paid' || !link) return { ignored: true };
  const { c, p } = await publicPayment(link.reference_id);
  if (link.amount_paid !== p.amountPaise) throw bad('The amount does not match');
  await settlePayment(c, p.id, 'upi', h.payload.payment?.entity.id);
  return { ok: true };
});

// ---------- Refunds ----------
staff('POST /bills/:id/refund', MANAGE, { body: z.object({ reason: zName(200), method: z.enum(['cash', 'upi', 'card']) }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const r = await c.db.bill.updateMany({ where: { id: params.id, status: 'PAID' }, data: { status: 'REFUNDED' } });
  const b = must(await c.db.bill.findUnique({ where: { id: params.id } }), 'Bill not found');
  if (!r.count) throw conflict(b.status === 'REFUNDED' ? 'This bill was already refunded' : 'Only a paid bill can be refunded');
  await c.db.refund.create({ data: { outletId: c.outletId, billId: b.id, amountPaise: b.totalPaise, method: body.method, reason: body.reason, actorId: c.actor!.userId, createdAt: c.now() } });
  await c.audit('bill.refund', 'Bill', b.id, { status: 'PAID' }, { amountPaise: b.totalPaise, method: body.method, reason: body.reason, invoiceNo: b.invoiceNo });
  c.emit({ type: 'bill', sessionId: b.sessionId });
}));

// ---------- Daily closing and GST ----------
/** Takings by working day, on the day the money came in. The GST summary below goes by invoice date instead. */
export async function daySummary(c: Ctx, from: string, to = from) {
  const range = c.dayRange(from, to);
  const [bills, refunds] = await Promise.all([
    c.db.bill.findMany({ where: { paidAt: range, status: { in: ['PAID', 'REFUNDED'] } }, include: { payments: { where: { status: 'SUCCESS' } } }, orderBy: { seq: 'asc' } }),
    c.db.refund.findMany({ where: { createdAt: range }, include: { bill: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  const byMethod: Record<string, number> = { cash: 0, upi: 0, card: 0 };
  for (const p of bills.flatMap((b) => b.payments)) byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amountPaise;
  const add = (k: 'totalPaise' | 'taxablePaise' | 'cgstPaise' | 'sgstPaise' | 'discountPaise' | 'serviceChargePaise') => bills.reduce((s, b) => s + b[k], 0);
  const refundPaise = refunds.reduce((s, r) => s + r.amountPaise, 0);
  return {
    bills, refunds,
    summary: {
      bills: bills.length, grossPaise: add('totalPaise'), taxablePaise: add('taxablePaise'), cgstPaise: add('cgstPaise'), sgstPaise: add('sgstPaise'), discountPaise: add('discountPaise'), serviceChargePaise: add('serviceChargePaise'),
      refunds: refunds.length, refundPaise, netPaise: add('totalPaise') - refundPaise, byMethod, cashRefundPaise: refunds.filter((r) => r.method === 'cash').reduce((s, r) => s + r.amountPaise, 0),
    },
  };
}
type Summary = Awaited<ReturnType<typeof daySummary>>['summary'];
const drawer = (openingPaise: number, s: Summary) => openingPaise + s.byMethod.cash - s.cashRefundPaise;
staff('GET /closing', CASH, {}, async ({ ctx, query }) => {
  const day = zDay.catch(ctx.workDay()).parse(query.get('day'));
  const { summary } = await daySummary(ctx, day);
  const [closing, history, openBills] = await Promise.all([ctx.db.dailyClosing.findFirst({ where: { dayKey: day } }), ctx.db.dailyClosing.findMany({ orderBy: { dayKey: 'desc' }, take: 14 }), ctx.db.tableSession.count({ where: { status: { not: 'closed' }, orders: { some: {} } } })]);
  // Late tables and refunds change a day that was already counted; the owner can then reopen it.
  const was = closing?.summary as { grossPaise: number; refundPaise: number } | undefined;
  const stale = !!closing && !!was && (closing.expectedCashPaise !== drawer(closing.openingCashPaise, summary) || was.grossPaise !== summary.grossPaise || was.refundPaise !== summary.refundPaise);
  return { dayKey: day, summary, closing, stale, history, openBills };
});
staff('POST /closing', CASH, { body: z.object({ day: zDay.optional(), openingCashPaise: zPaise, countedCashPaise: zPaise }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const day = body.day ?? c.workDay();
  if (day > c.workDay()) throw bad('That day has not happened yet');
  if (await c.db.dailyClosing.findFirst({ where: { dayKey: day } })) throw conflict('This day is already closed');
  const { summary } = await daySummary(c, day);
  const expected = drawer(body.openingCashPaise, summary);
  const r = await c.db.dailyClosing.create({ data: { outletId: c.outletId, dayKey: day, openingCashPaise: body.openingCashPaise, countedCashPaise: body.countedCashPaise, expectedCashPaise: expected, differencePaise: body.countedCashPaise - expected, summary, closedById: c.actor!.userId, createdAt: c.now() } });
  await c.audit('closing', 'DailyClosing', r.id, undefined, { day, expected, counted: body.countedCashPaise });
  return r;
}));

staff('POST /closing/reopen', OWNER, { body: z.object({ day: zDay, reason: zName(200) }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const r = must(await c.db.dailyClosing.findFirst({ where: { dayKey: body.day } }), 'This day is not closed');
  await c.audit('closing.reopen', 'DailyClosing', r.id, { day: r.dayKey, openingCashPaise: r.openingCashPaise, countedCashPaise: r.countedCashPaise, expectedCashPaise: r.expectedCashPaise, differencePaise: r.differencePaise }, { reason: body.reason });
  await c.db.dailyClosing.delete({ where: { id: r.id } });
}));

const GST_HEAD = ['Invoice', 'Date', 'Type', 'GST %', 'Taxable', 'CGST', 'SGST', 'Tax total'];
async function gstRows(c: Ctx, q: URLSearchParams) {
  const from = zDay.parse(q.get('from') ?? c.today()), to = zDay.parse(q.get('to') ?? from);
  if (to < from) throw bad('The end date is before the start date');
  const range = { gte: zonedDayStart(from, c.tz), lt: zonedDayStart(addDays(to, 1), c.tz) };
  // A sale belongs to the tax period of its invoice, whenever it was paid; a refund to the day it was given.
  const [bills, refunds] = await Promise.all([c.db.bill.findMany({ where: { issuedAt: range, status: { in: ['PAID', 'REFUNDED'] } }, orderBy: { seq: 'asc' } }), c.db.refund.findMany({ where: { createdAt: range }, include: { bill: true }, orderBy: { createdAt: 'asc' } })]);
  const rows = [...bills.map((b) => ({ b, sign: 1, at: b.issuedAt })), ...refunds.map((r) => ({ b: r.bill, sign: -1, at: r.createdAt }))].flatMap(({ b, sign, at }) =>
    (b.taxBreakup as unknown as TaxRow[]).map((r) => ({ invoice: b.invoiceNo, date: dayKey(at, c.tz), type: sign > 0 ? 'Sale' : 'Refund', gstBp: r.gstBp, taxable: sign * r.taxablePaise, cgst: sign * r.cgstPaise, sgst: sign * r.sgstPaise })));
  const total = (k: 'taxable' | 'cgst' | 'sgst') => rows.reduce((s, r) => s + r[k], 0);
  return { from, to, rows, total };
}
staff('GET /reports/gst.csv', CASH, {}, async ({ ctx, query }) => {
  const { from, to, rows, total } = await gstRows(ctx, query);
  return csvResponse(`gst-summary-${from}-to-${to}.csv`, GST_HEAD, [
    ...rows.map((r) => [r.invoice, r.date, r.type, r.gstBp / 100, fixed2(r.taxable), fixed2(r.cgst), fixed2(r.sgst), fixed2(r.cgst + r.sgst)]),
    ['TOTAL', '', '', '', fixed2(total('taxable')), fixed2(total('cgst')), fixed2(total('sgst')), fixed2(total('cgst') + total('sgst'))],
  ]);
});
staff('GET /reports/gst.pdf', CASH, {}, async ({ ctx, query }) => {
  const { from, to, rows, total } = await gstRows(ctx, query);
  const rates = [...new Set(rows.map((r) => r.gstBp))].sort((a, b) => a - b);
  const pdf = await buildPdf((d) => {
    d.font('B').fontSize(16).text('GST summary for your accountant').font('R').fontSize(9).text(`${ctx.outlet.name}   GSTIN ${ctx.outlet.gstin || 'not entered'}`).text(`${formatDay(from)} to ${formatDay(to)}`);
    d.fillColor('#7a4d00').text('This is a summary, not a GST return. Rates are as configured by the restaurant; ask your CA to verify them.').fillColor('black');
    const cols = [{ head: 'GST %', width: 80, get: (r: number) => `${r / 100}%` }, ...(['taxable', 'cgst', 'sgst'] as const).map((k) => ({ head: k === 'taxable' ? 'Taxable value' : k.toUpperCase(), width: 140, align: 'right' as const, get: (g: number) => fixed2(rows.filter((r) => r.gstBp === g).reduce((s, r) => s + r[k], 0)) }))];
    heading(d, 'By rate (refunds deducted)'); table(d, cols, rates);
    d.font('B').text(`Total taxable ${fixed2(total('taxable'))}   CGST ${fixed2(total('cgst'))}   SGST ${fixed2(total('sgst'))}`).font('R');
    heading(d, 'Invoices');
    table(d, [{ head: 'Invoice', width: 105, get: (r) => r.invoice }, { head: 'Date', width: 75, get: (r) => r.date }, { head: 'Type', width: 55, get: (r) => r.type }, { head: 'GST %', width: 50, get: (r) => String(r.gstBp / 100) }, { head: 'Taxable', width: 80, align: 'right', get: (r) => fixed2(r.taxable) }, { head: 'CGST', width: 70, align: 'right', get: (r) => fixed2(r.cgst) }, { head: 'SGST', width: 70, align: 'right', get: (r) => fixed2(r.sgst) }], rows);
  });
  return fileResponse(pdf, 'application/pdf', `gst-summary-${from}-to-${to}.pdf`, 'no-store');
});
