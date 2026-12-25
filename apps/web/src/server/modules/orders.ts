import { z } from 'zod';
import type { Order, OrderItem, TableSession, Ticket } from '@prisma/client';
import { formatDateTime } from '@/lib/time';
import { open, rateLimit, staff } from '../api/router';
import type { CustomerCtx } from '../api/access';
import type { Ctx } from '../ctx';
import { randomToken, verifySecret } from '../crypto';
import { bad, conflict, forbidden, must } from '../errors';
import { fileResponse } from '../files';
import { log } from '../log';
import { sendMessage } from '../messaging';
import { whatsappOn } from '../messaging/adapters';
import { buildPdf } from '../pdf';
import { printKot } from '../printer';
import { ANY, CASH, FLOOR, KITCHEN } from '../roles';
import { zName, zPhone, zText } from '../validate';
import { alertScope, alertWaiter, isManager, raiseAlert, resolveAlerts } from './alerts';
import { publicMenu, servedNow } from './menu';
import { tableFromToken } from './outlet';
import { LIVE_ORDER, setTableState } from './table-state';

// ---------- Hooks: billing and inventory plug in here without a circular import ----------
type SessionHook = (c: Ctx, s: TableSession) => Promise<void>;
type OrderHook = (c: Ctx, items: OrderItem[], orderId: string) => Promise<void>;
export const hooks = { beforeNewItems: [] as SessionHook[], onConfirmed: [] as OrderHook[], onVoided: [] as OrderHook[] };

// ---------- Lines and prices ----------
const zLine = z.object({ menuItemId: z.string(), variantId: z.string().nullish(), addOnIds: z.array(z.string()).max(20).default([]), qty: z.number().int().min(1).max(50), notes: zText(200).default('') });
export type Line = z.infer<typeof zLine>;
export interface CartLine extends Line { id: string }
const cartOf = (s: TableSession) => ((s.cart as { lines?: CartLine[] })?.lines ?? []) as CartLine[];

/** Looks the line up in the live menu. The browser never decides a price. Guests can only order what is being served now; staff can make exceptions. */
const dishesOf = (c: Ctx, lines: Line[]) => c.db.menuItem.findMany({ where: { id: { in: lines.map((l) => l.menuItemId) } }, include: { variants: true, addOns: true } });
/** Prices many lines with one trip to the database. */
export async function priceLines(c: Ctx, lines: Line[], guest = false) { const dishes = await dishesOf(c, lines); return lines.map((l) => priceWith(c, dishes, l, guest)); }
export const priceLine = async (c: Ctx, l: Line, guest = false) => (await priceLines(c, [l], guest))[0];
function priceWith(c: Ctx, dishes: Awaited<ReturnType<typeof dishesOf>>, l: Line, guest: boolean) {
  const i = must(dishes.find((x) => x.id === l.menuItemId), 'That dish is no longer on the menu');
  if (!i.available || i.archived) throw conflict(`${i.name} is sold out`, 'sold_out');
  if (guest && !servedNow(c, i)) throw conflict(`${i.name} is not served at this time`, 'not_now');
  const v = l.variantId ? must(i.variants.find((x) => x.id === l.variantId), 'That size is no longer available') : null;
  if (!v && i.variants.length) throw bad(`Choose a size for ${i.name}`, 'needs_variant');
  const addOns = l.addOnIds.map((id) => must(i.addOns.find((x) => x.id === id), 'That add-on is no longer available'));
  return {
    menuItemId: i.id, name: i.name, variantId: v?.id ?? null, variantName: v?.name ?? '', addOns: addOns.map(({ id, name, pricePaise }) => ({ id, name, pricePaise })),
    qty: l.qty, unitPricePaise: (v?.pricePaise ?? i.pricePaise) + addOns.reduce((s, a) => s + a.pricePaise, 0), gstBp: i.gstBp, hsn: i.hsn, notes: l.notes,
  };
}

// ---------- Sessions ----------
/** A cart nobody has touched for this long, with nothing ordered, belongs to guests who have left. */
const IDLE_MIN = 30;
export async function openSession(c: Ctx, tableId: string, extra: Partial<Pick<TableSession, 'covers' | 'waiterStaffId'>> = {}) {
  await c.db.diningTable.update({ where: { id: tableId }, data: { active: true } }); // locks the row so two phones cannot open two sessions
  const cur = await c.db.tableSession.findFirst({ where: { tableId, status: { not: 'closed' } }, include: { orders: { where: LIVE_ORDER, take: 1 } } });
  if (cur) {
    const { orders, ...s } = cur, personal = cartOf(s).length > 0 || !!s.customerId;
    // Earlier guests who left without ordering must not leave their cart and phone number to the next ones.
    if (orders.length || !personal || (s.lastActiveAt ?? s.openedAt) >= c.inSec(-IDLE_MIN * 60)) return c.db.tableSession.update({ where: { id: s.id }, data: { lastActiveAt: c.now() } });
    await c.db.tableSession.update({ where: { id: s.id }, data: { status: 'closed', closedAt: c.now() } });
    await resolveAlerts(c, { sessionId: s.id });
    c.emit({ type: 'session', sessionId: s.id });
  }
  const s = await c.db.tableSession.create({ data: { outletId: c.outletId, tableId, token: randomToken(), cart: { lines: [] }, openedAt: c.now(), lastActiveAt: c.now(), ...extra } });
  c.emit({ type: 'session', sessionId: s.id });
  return s;
}
/** Writes a harmless value first so that, on Postgres, two phones changing one table wait for each other. */
async function lockSession(c: Ctx, id: string) {
  await c.db.tableSession.updateMany({ where: { id }, data: { covers: { increment: 0 } } });
  return must(await c.db.tableSession.findUnique({ where: { id }, include: { table: true } }), 'Session not found');
}
const assertOpen = (s: TableSession) => { if (s.status === 'closed') throw conflict('This bill is closed. Scan the QR code again to start a new order.', 'session_closed'); };

open('POST /t/:token/session', 'public', { rate: { max: 300, windowSec: 60 } }, async ({ params }) => {
  const { c, table } = await tableFromToken(params.token);
  if (!c.features.qrOrdering) throw forbidden('This restaurant takes orders at the table only');
  const s = await c.tx((x) => openSession(x, table.id));
  return { token: s.token, sessionId: s.id, tableNumber: table.number, outletName: c.outlet.name };
});

// ---------- Customer ----------
const isLive = (o: Order & { items: OrderItem[] }) => o.status !== 'CANCELLED' && o.items.some((i) => i.status === 'active');
const live = (s: { orders: (Order & { items: OrderItem[]; ticket: Ticket | null })[] }) => s.orders.filter(isLive);
const lineTotal = (i: OrderItem) => (i.status === 'active' ? i.qty * i.unitPricePaise : 0);

export async function sessionView(c: Ctx, id: string) {
  const s = must(await c.db.tableSession.findUnique({
    where: { id }, include: { table: true, customer: true, orders: { orderBy: { placedAt: 'asc' }, include: { items: { orderBy: { createdAt: 'asc' } }, ticket: true } }, bills: { where: { status: { not: 'CANCELLED' } }, orderBy: { issuedAt: 'desc' }, include: { payments: true } } },
  }), 'Session not found');
  const acked = new Set((await c.db.alert.findMany({ where: { sessionId: id, kind: 'new_order', status: { in: ['acked', 'resolved'] } } })).map((a) => a.orderId));
  const status = (o: (typeof s.orders)[number]) =>
    !isLive(o) ? 'cancelled' : o.status === 'PENDING_CONFIRMATION' ? (acked.has(o.id) ? 'confirming' : 'placed')
      : o.ticket?.status === 'SERVED' ? 'served' : o.ticket?.status === 'READY' ? 'ready' : 'preparing';
  return {
    ...s, runningTotalPaise: live(s).flatMap((o) => o.items).reduce((t, i) => t + lineTotal(i), 0),
    orders: s.orders.map((o) => ({ id: o.id, status: status(o), source: o.source, placedAt: o.placedAt, note: o.note, ticketId: o.ticket?.id ?? null, ticketNumber: o.ticket?.number ?? null, items: o.items })),
  };
}
open<undefined, CustomerCtx>('GET /c/state', 'customer', {}, async ({ ctx: { c, session } }) => {
  const s = await sessionView(c, session.id);
  // A dish that went off the menu stays in view, marked, so the guest can take it out. Hiding it would block the order with no way to fix it.
  const dishes = cartOf(s).length ? await dishesOf(c, cartOf(s)) : [];
  const lines = cartOf(s).map((l) => {
    try { return { id: l.id, ...priceWith(c, dishes, l, true), soldOut: false }; }
    catch { return { id: l.id, menuItemId: l.menuItemId, name: dishes.find((x) => x.id === l.menuItemId)?.name ?? '', variantName: '', addOns: [], qty: l.qty, unitPricePaise: 0, notes: l.notes, soldOut: true }; }
  });
  const bill = s.bills[0];
  return {
    outlet: { name: c.outlet.name }, table: s.table ? { number: s.table.number } : null, session: { status: s.status },
    cart: { lines, subtotalPaise: lines.reduce((t, l) => t + l.qty * l.unitPricePaise, 0) },
    orders: s.orders, runningTotalPaise: s.runningTotalPaise,
    customer: s.customer ? { phone: `${'•'.repeat(6)}${s.customer.phone.slice(-4)}`, marketing: s.customer.consentMarketing } : null,
    bill: bill ? { status: bill.status, totalPaise: bill.totalPaise } : null, whatsapp: whatsappOn(), now: c.now(),
  };
});
open<undefined, CustomerCtx>('GET /c/menu', 'customer', {}, async ({ ctx: { c } }) => ({ outlet: { name: c.outlet.name }, categories: await publicMenu(c) }));

async function editCart(ctx: CustomerCtx, fn: (lines: CartLine[], c: Ctx) => Promise<CartLine[]> | CartLine[]) {
  await ctx.c.tx(async (c) => {
    // Read inside the transaction: several phones share this cart.
    const s = await lockSession(c, ctx.session.id);
    assertOpen(s);
    const lines = await fn(cartOf(s), c);
    if (lines.length > 60) throw bad('Too many lines in the cart');
    await c.db.tableSession.update({ where: { id: s.id }, data: { cart: { lines } as object, lastActiveAt: c.now() } });
    c.emit({ type: 'session', sessionId: s.id });
  });
}
const key = (l: Line) => JSON.stringify([l.menuItemId, l.variantId ?? null, [...l.addOnIds].sort(), l.notes]);
open<typeof zLine, CustomerCtx>('POST /c/cart', 'customer', { body: zLine }, ({ ctx, body }) => editCart(ctx, async (lines, c) => {
  await priceLine(c, body, true);
  const same = lines.find((l) => key(l) === key(body));
  if (same) return lines.map((l) => (l === same ? { ...l, qty: Math.min(50, l.qty + body.qty) } : l));
  return [...lines, { ...body, id: randomToken(6) }];
}));
const zQty = z.object({ qty: z.number().int().min(0).max(50) });
open<typeof zQty, CustomerCtx>('PATCH /c/cart/:lineId', 'customer', { body: zQty }, ({ ctx, params, body }) =>
  editCart(ctx, (lines) => lines.flatMap((l) => (l.id !== params.lineId ? [l] : body.qty ? [{ ...l, qty: body.qty }] : []))));

const zPlace = z.object({ idempotencyKey: z.string().min(1).max(80), note: zText(300).default('') });
open<typeof zPlace, CustomerCtx>('POST /c/orders', 'customer', { body: zPlace }, async ({ ctx, body }) => {
  await rateLimit(`order ${ctx.session.id}`, 10, 60);
  return ctx.c.tx((c) => placeOrder(c, ctx.session.id, body));
});
/** Turns the shared cart into an order and rings a waiter. Runs inside a transaction. */
export async function placeOrder(c: Ctx, sessionId: string, body: z.infer<typeof zPlace>) {
    const idempotencyKey = `${sessionId}:${body.idempotencyKey}`;
    const s = await lockSession(c, sessionId);
    const dup = await c.db.order.findFirst({ where: { idempotencyKey } });
    if (dup) return { orderId: dup.id };
    assertOpen(s);
    if (!cartOf(s).length) throw bad('Your cart is empty', 'empty_cart');
    const lines = await priceLines(c, cartOf(s), true);
    for (const h of hooks.beforeNewItems) await h(c, s);
    const o = await c.db.order.create({
      data: { outletId: c.outletId, sessionId: s.id, source: 'qr', status: 'PENDING_CONFIRMATION', note: body.note, idempotencyKey, placedAt: c.now(), items: { create: lines.map((l) => ({ ...l, outletId: c.outletId, createdAt: c.now() })) } },
    });
    await c.db.tableSession.update({ where: { id: s.id }, data: { cart: { lines: [] } } });
    const n = lines.reduce((t, l) => t + l.qty, 0);
    const { waiter } = await alertWaiter(c, { kind: 'new_order', title: `Table ${s.table?.number}: new order (${n} item${n === 1 ? '' : 's'})`, tableId: s.tableId, sessionId: s.id, orderId: o.id, tableNumber: s.table?.number ?? null, items: n, currentWaiterId: s.waiterStaffId });
    if (waiter && !s.waiterStaffId) await c.db.tableSession.update({ where: { id: s.id }, data: { waiterStaffId: waiter.id } });
    if (s.tableId) await setTableState(c, s.tableId, 'occupied', 'pos');
    c.emit({ type: 'order', sessionId: s.id });
    return { orderId: o.id };
}
const zCall = z.object({ reason: z.enum(['waiter', 'bill']) });
open<typeof zCall, CustomerCtx>('POST /c/call', 'customer', { body: zCall }, ({ ctx, body }) => ctx.c.tx(async (c) => {
  await rateLimit(`call ${ctx.session.id}`, 20, 60);
  const s = must(await c.db.tableSession.findUnique({ where: { id: ctx.session.id }, include: { table: true } }));
  assertOpen(s);
  const kind = body.reason === 'bill' ? 'request_bill' : 'call_waiter';
  if (await c.db.alert.findFirst({ where: { sessionId: s.id, kind, status: 'open' } })) return { ok: true, already: true };
  await alertWaiter(c, { kind, title: `Table ${s.table?.number}: ${body.reason === 'bill' ? 'wants the bill' : 'is calling you'}`, tableId: s.tableId, sessionId: s.id, tableNumber: s.table?.number ?? null, currentWaiterId: s.waiterStaffId });
  return { ok: true };
}));
export const zCustomer = z.object({ phone: zPhone, name: zText(80).optional(), birthday: z.string().regex(/^(\d{2}-\d{2})?$/, 'Use MM-DD').optional(), marketing: z.boolean().default(false) });
/** Marketing consent is only ever switched on by a ticked box; leaving it unticked never removes an earlier choice. */
export async function attachCustomer(c: Ctx, sessionId: string, b: z.infer<typeof zCustomer>) {
  const extra = { ...(b.name ? { name: b.name } : {}), ...(b.birthday ? { birthday: b.birthday } : {}) };
  const yes = b.marketing ? { consentMarketing: true, consentAt: c.now(), optedOutAt: null } : {};
  const cu = await c.db.customer.upsert({
    where: { outletId_phone: { outletId: c.outletId, phone: b.phone } },
    update: { consentTransactional: true, ...extra, ...yes },
    create: { outletId: c.outletId, phone: b.phone, consentTransactional: true, consentAt: c.now(), ...extra, ...yes },
  });
  await c.db.tableSession.update({ where: { id: sessionId }, data: { customerId: cu.id, lastActiveAt: c.now() } });
  c.emit({ type: 'session', sessionId });
  return cu;
}
open<typeof zCustomer, CustomerCtx>('POST /c/customer', 'customer', { body: zCustomer }, async ({ ctx, body }) => {
  await rateLimit(`cust ${ctx.session.id}`, 10, 60);
  await ctx.c.tx((c) => attachCustomer(c, ctx.session.id, body));
});

// ---------- Confirming and adding (waiter) ----------
export async function nextNumber(c: Ctx, k: string): Promise<number> {
  return (await c.db.counter.upsert({ where: { outletId_key: { outletId: c.outletId, key: k } }, update: { value: { increment: 1 } }, create: { outletId: c.outletId, key: k, value: 1 } })).value;
}
async function releaseToKitchen(c: Ctx, orderId: string, s: TableSession) {
  const items = await c.db.orderItem.findMany({ where: { orderId, status: 'active' } });
  const day = c.workDay();
  const tk = await c.db.ticket.create({ data: { outletId: c.outletId, orderId, dayKey: day, number: await nextNumber(c, `ticket:${day}`), createdAt: c.now() } });
  for (const h of hooks.onConfirmed) await h(c, items, orderId);
  if (s.tableId) await setTableState(c, s.tableId, 'occupied', 'pos');
  c.emit({ type: 'order', sessionId: s.id });
  c.emit({ type: 'ticket', sessionId: s.id });
  c.afterCommit(() => void printKot(c.outletId, tk.id).catch((e) => log.error('kitchen ticket did not print', { outletId: c.outletId, err: e })));
  return { orderId, ticketId: tk.id, ticketNumber: tk.number };
}
export async function addOrder(c: Ctx, s: TableSession, lines: Line[], source: 'waiter' | 'counter', note = '') {
  assertOpen(s);
  for (const h of hooks.beforeNewItems) await h(c, s);
  const priced = [];
  for (const l of lines) priced.push(await priceLine(c, l));
  const o = await c.db.order.create({
    data: { outletId: c.outletId, sessionId: s.id, source, status: 'CONFIRMED', note, placedAt: c.now(), confirmedAt: c.now(), confirmedByStaffId: c.actor?.staffId, items: { create: priced.map((l) => ({ ...l, outletId: c.outletId, createdAt: c.now() })) } },
  });
  if (!s.waiterStaffId && c.actor?.role === 'waiter') await c.db.tableSession.update({ where: { id: s.id }, data: { waiterStaffId: c.actor.staffId } });
  return releaseToKitchen(c, o.id, s);
}
staff('POST /orders/:id/confirm', FLOOR, { body: z.object({ items: z.array(zLine).min(1).max(60).optional() }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const claimed = await c.db.order.updateMany({ where: { id: params.id, status: 'PENDING_CONFIRMATION' }, data: { status: 'CONFIRMED', confirmedAt: c.now(), confirmedByStaffId: c.actor!.staffId } });
  const o = must(await c.db.order.findUnique({ where: { id: params.id }, include: { session: true, items: true } }), 'Order not found');
  if (!claimed.count) throw conflict('This order was already handled');
  if (body.items) {
    const lines = await priceLines(c, body.items);
    await c.db.orderItem.deleteMany({ where: { orderId: o.id } });
    await c.db.orderItem.createMany({ data: lines.map((l) => ({ ...l, orderId: o.id, outletId: c.outletId, createdAt: c.now() })) });
    await c.audit('order.edited_at_table', 'Order', o.id, { items: o.items.map((i) => `${i.qty} ${i.name}`) }, { items: lines.map((i) => `${i.qty} ${i.name}`) });
  }
  if (c.actor!.role === 'waiter') await c.db.tableSession.update({ where: { id: o.sessionId }, data: { waiterStaffId: c.actor!.staffId } });
  await resolveAlerts(c, { orderId: o.id, kind: 'new_order' });
  const r = await releaseToKitchen(c, o.id, o.session);
  if (o.session.customerId) {
    const cu = await c.db.customer.findUnique({ where: { id: o.session.customerId } });
    const table = o.session.tableId ? await c.db.diningTable.findUnique({ where: { id: o.session.tableId } }) : null;
    if (cu?.consentTransactional) await sendMessage(c, { channel: 'whatsapp', type: 'order_status', to: cu.phone, toName: cu.name, vars: { restaurant: c.outlet.name, table: table?.number ?? '-' } });
  }
  return r;
}));
staff('POST /orders/:id/reject', FLOOR, { body: z.object({ reason: zName(200) }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const r = await c.db.order.updateMany({ where: { id: params.id, status: 'PENDING_CONFIRMATION' }, data: { status: 'CANCELLED', note: body.reason } });
  if (!r.count) throw conflict('This order was already handled');
  const o = await c.db.order.findUniqueOrThrow({ where: { id: params.id } });
  await resolveAlerts(c, { orderId: o.id });
  await c.audit('order.reject', 'Order', o.id, undefined, { reason: body.reason });
  c.emit({ type: 'order', sessionId: o.sessionId });
}));
staff('POST /sessions', FLOOR, { body: z.object({ tableId: z.string(), covers: z.number().int().min(1).max(50).default(2) }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  must(await c.db.diningTable.findUnique({ where: { id: body.tableId } }), 'Table not found');
  const s = await openSession(c, body.tableId, { covers: body.covers, waiterStaffId: c.actor!.role === 'waiter' ? c.actor!.staffId : null });
  await setTableState(c, body.tableId, 'occupied', 'pos');
  return { sessionId: s.id };
}));
staff('POST /sessions/:id/orders', FLOOR, { body: z.object({ items: z.array(zLine).min(1).max(60), note: zText(300).default('') }) }, ({ ctx, params, body }) => ctx.tx(async (c) =>
  addOrder(c, must(await c.db.tableSession.findUnique({ where: { id: params.id } }), 'Session not found'), body.items, 'waiter', body.note)));
/** BILL-09: takeaway and counter orders have a session without a table. */
staff('POST /counter-orders', CASH, { body: z.object({ items: z.array(zLine).min(1).max(60), label: zText(60).default('') }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const n = await nextNumber(c, `takeaway:${c.workDay()}`);
  const s = await c.db.tableSession.create({ data: { outletId: c.outletId, type: 'takeaway', label: body.label || `Takeaway ${n}`, token: randomToken(), covers: 1, cart: { lines: [] }, openedAt: c.now() } });
  return { sessionId: s.id, ...(await addOrder(c, s, body.items, 'counter')) };
}));
staff('GET /sessions/:id', FLOOR, {}, async ({ ctx, params }) => { const { token: _t, ...s } = await sessionView(ctx, params.id); return s; });
staff('PATCH /sessions/:id', FLOOR, { body: z.object({ covers: z.number().int().min(1).max(50).optional(), waiterStaffId: z.string().optional() }) }, async ({ ctx, params, body }) => {
  if (body.waiterStaffId) must(await ctx.db.staff.findUnique({ where: { id: body.waiterStaffId } }), 'Waiter not found');
  await ctx.db.tableSession.update({ where: { id: params.id }, data: body });
  ctx.emit({ type: 'session', sessionId: params.id });
});

// ---------- Voids ----------
/** A signed-in manager approves by being signed in; anyone else needs a manager's PIN. */
export async function managerApproval(c: Ctx, pin?: string): Promise<string> {
  if (isManager(c)) return c.actor!.name;
  if (!pin) throw forbidden('A manager PIN is needed for this');
  await rateLimit(`pin ${c.outletId} ${c.actor!.userId}`, 5, 300);
  const ms = await c.db.membership.findMany({ where: { active: true, role: { in: ['owner', 'manager'] }, pinHash: { not: null } }, include: { user: true } });
  let m: (typeof ms)[number] | undefined;
  for (const x of ms) if (await verifySecret(pin, x.pinHash)) { m = x; break; }
  if (!m) throw forbidden('That manager PIN is wrong');
  return m.user.name;
}
staff('POST /order-items/:id/void', FLOOR, { body: z.object({ reason: zName(200), pin: z.string().max(10).optional() }) }, async ({ ctx, params, body }) => {
  const approvedBy = await managerApproval(ctx, body.pin);
  await ctx.tx(async (c) => {
    const i = must(await c.db.orderItem.findUnique({ where: { id: params.id }, include: { order: { include: { session: true, ticket: true } } } }), 'Item not found');
    if (i.status !== 'active') throw conflict('This item was already cancelled');
    if (i.order.session.status === 'closed') throw conflict('The bill is already closed. Use a refund instead.');
    for (const h of hooks.beforeNewItems) await h(c, i.order.session);
    await c.db.orderItem.update({ where: { id: i.id }, data: { status: 'void', voidReason: body.reason } });
    for (const h of hooks.onVoided) await h(c, [i], i.orderId);
    await c.audit('order.void_item', 'OrderItem', i.id, { name: i.name, qty: i.qty, amountPaise: i.qty * i.unitPricePaise }, { reason: body.reason, approvedBy });
    if (i.order.ticket && i.order.ticket.status !== 'SERVED' && !(await c.db.orderItem.count({ where: { orderId: i.orderId, status: 'active' } }))) {
      await c.db.ticket.update({ where: { id: i.order.ticket.id }, data: { status: 'CANCELLED' } });
      await resolveAlerts(c, { orderId: i.orderId, kind: 'order_ready' });
    }
    // A takeaway has no table to free, so it ends when nothing is left on it.
    if (!i.order.session.tableId && !(await c.db.order.count({ where: { sessionId: i.order.sessionId, ...LIVE_ORDER } }))) await c.db.tableSession.update({ where: { id: i.order.sessionId }, data: { status: 'closed', closedAt: c.now() } });
    c.emit({ type: 'order', sessionId: i.order.sessionId });
    c.emit({ type: 'ticket', sessionId: i.order.sessionId });
  });
});

// ---------- Kitchen ----------
staff('GET /kds', KITCHEN, {}, async ({ ctx }) => {
  const rows = await ctx.db.ticket.findMany({ where: { status: { in: ['NEW', 'PREPARING', 'READY'] } }, orderBy: { createdAt: 'asc' }, include: { order: { include: { items: true, session: { include: { table: true } } } } } });
  const now = ctx.now().getTime();
  const sla = ctx.settings.kdsSlaMin * 60_000;
  return {
    now: ctx.now(), slaMin: ctx.settings.kdsSlaMin,
    tickets: rows.map(({ order, ...k }) => {
      const age = now - k.createdAt.getTime();
      return {
        ...k, tableNumber: order.session.table?.number ?? null, label: order.session.label, note: order.note,
        sla: k.status === 'READY' || age < sla * 0.75 ? 'ok' : age < sla ? 'warn' : 'late',
        items: order.items.map((i) => ({ id: i.id, name: i.name, variantName: i.variantName, addOns: (i.addOns as { name: string }[]).map((a) => a.name), qty: i.qty, notes: i.notes, void: i.status !== 'active' })),
      };
    }),
  };
});
const NEXT: Record<string, { from: string; roles: readonly string[]; stamp: 'preparingAt' | 'readyAt' | 'servedAt' }> = {
  PREPARING: { from: 'NEW', roles: ['owner', 'manager', 'kitchen'], stamp: 'preparingAt' },
  READY: { from: 'PREPARING', roles: ['owner', 'manager', 'kitchen'], stamp: 'readyAt' },
  SERVED: { from: 'READY', roles: ['owner', 'manager', 'waiter', 'cashier'], stamp: 'servedAt' },
};
staff('POST /tickets/:id/status', ANY, { body: z.object({ status: z.enum(['PREPARING', 'READY', 'SERVED']) }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const n = NEXT[body.status];
  if (!n.roles.includes(c.actor!.role)) throw forbidden();
  const r = await c.db.ticket.updateMany({ where: { id: params.id, status: n.from }, data: { status: body.status, [n.stamp]: c.now() } });
  const k = must(await c.db.ticket.findUnique({ where: { id: params.id }, include: { order: { include: { session: { include: { table: true } } } } } }), 'Ticket not found');
  if (!r.count) throw conflict(`This ticket is ${k.status.toLowerCase()}, so it cannot move to ${body.status.toLowerCase()}`);
  const s = k.order.session;
  const where = s.table ? `Table ${s.table.number}` : s.label;
  if (body.status === 'READY') {
    const a = { kind: 'order_ready', title: `${where}: order ready`, tableId: s.tableId, sessionId: s.id, orderId: k.orderId };
    // The table's own waiter if still on shift, otherwise a colleague, otherwise the manager; unanswered alerts move on (ORD-04).
    if (s.table) await alertWaiter(c, { ...a, tableNumber: s.table.number, currentWaiterId: s.waiterStaffId });
    else await raiseAlert(c, { ...a, priority: 'high', ringing: true, targetRole: 'cashier' });
  }
  if (body.status === 'SERVED') await resolveAlerts(c, { orderId: k.orderId, kind: 'order_ready' });
  c.emit({ type: 'ticket', sessionId: s.id });
  c.emit({ type: 'order', sessionId: s.id });
  return { ok: true, status: k.status };
}));
/** KOT for an 80 mm printer, as a PDF print view (ORD-09). */
staff('GET /tickets/:id/kot.pdf', ANY, {}, async ({ ctx, params }) => {
  const k = must(await ctx.db.ticket.findUnique({ where: { id: params.id }, include: { order: { include: { items: true, session: { include: { table: true } } } } } }), 'Ticket not found');
  const items = k.order.items.filter((i) => i.status === 'active');
  const pdf = await buildPdf((d) => {
    d.font('B').fontSize(16).text(`KOT ${k.number}`, { align: 'center' }).fontSize(20).text(k.order.session.table ? `TABLE ${k.order.session.table.number}` : k.order.session.label, { align: 'center' });
    d.font('R').fontSize(9).text(formatDateTime(k.createdAt, ctx.tz), { align: 'center' }).moveDown();
    for (const i of items) {
      d.font('B').fontSize(12).text(`${i.qty} x ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`);
      const extra = [...(i.addOns as { name: string }[]).map((a) => `+ ${a.name}`), i.notes].filter(Boolean).join(', ');
      if (extra) d.font('R').fontSize(10).text(extra, { indent: 14 });
    }
    if (k.order.note) d.moveDown().font('R').fontSize(10).text(`Note: ${k.order.note}`);
  }, { size: [227, 200 + items.length * 34], margin: 12 });
  return fileResponse(pdf, 'application/pdf', `kot-${k.number}.pdf`, 'no-store');
});

// ---------- Waiter home ----------
staff('GET /waiter/state', FLOOR, {}, async ({ ctx }) => {
  const sid = ctx.actor!.staffId;
  const [alerts, tables, sessions, att, mine] = await Promise.all([
    ctx.db.alert.findMany({ where: { status: { in: ['open', 'acked'] }, ...alertScope(ctx) }, orderBy: { createdAt: 'desc' } }),
    ctx.db.diningTable.findMany({ where: { active: true }, include: { area: true }, orderBy: { number: 'asc' } }),
    ctx.db.tableSession.findMany({ where: { status: { not: 'closed' } }, include: { orders: { include: { items: true, ticket: true } }, bills: { where: { status: { in: ['ISSUED', 'PAID'] } } } } }),
    sid ? ctx.db.attendance.findUnique({ where: { staffId_dayKey: { staffId: sid, dayKey: ctx.workDay() } } }) : null,
    sid ? ctx.db.sectionAssignment.findMany({ where: { staffId: sid } }) : [],
  ]);
  const summary = (s: (typeof sessions)[number]) => ({
    id: s.id, label: s.label, waiterStaffId: s.waiterStaffId, covers: s.covers, openedAt: s.openedAt,
    pending: s.orders.filter((o) => o.status === 'PENDING_CONFIRMATION').length, ready: s.orders.filter((o) => o.ticket?.status === 'READY').length,
    cooking: s.orders.filter((o) => ['NEW', 'PREPARING'].includes(o.ticket?.status ?? '')).length, orders: live(s).length,
    totalPaise: live(s).flatMap((o) => o.items).reduce((t, i) => t + lineTotal(i), 0), bill: s.bills[0] ? { id: s.bills[0].id, status: s.bills[0].status } : null,
  });
  const byTable = new Map(sessions.filter((s) => s.tableId).map((s) => [s.tableId, s]));
  return {
    now: ctx.now(), staffId: sid, onShift: !!att?.checkInAt && !att.checkOutAt, alerts,
    tables: tables.map((t) => ({ id: t.id, number: t.number, seats: t.seats, area: t.area.name, state: t.state, stateSince: t.stateSince, stateSource: t.stateSource, mine: mine.some((m) => m.tableId === t.id), session: byTable.has(t.id) ? summary(byTable.get(t.id)!) : null })),
    takeaway: sessions.filter((s) => !s.tableId).map(summary),
  };
});
