import type { Alert, Prisma } from '@prisma/client';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { conflict, forbidden, must } from '../errors';
import { sendMessage, type Outgoing } from '../messaging';
import { FLOOR } from '../roles';

type NewAlert = Pick<Alert, 'kind' | 'title'> & Partial<Pick<Alert, 'body' | 'tableId' | 'sessionId' | 'orderId' | 'targetStaffId' | 'targetRole' | 'priority' | 'ringing' | 'dueAt'>>;
export async function raiseAlert(c: Ctx, a: NewAlert): Promise<Alert> {
  const r = await c.db.alert.create({ data: { ...a, outletId: c.outletId, triedStaffIds: a.targetStaffId ? [a.targetStaffId] : [], createdAt: c.now() } });
  c.emit({ type: 'alert', sessionId: a.sessionId });
  return r;
}
export async function resolveAlerts(c: Ctx, where: Prisma.AlertWhereInput) {
  const r = await c.db.alert.updateMany({ where: { ...where, status: { in: ['open', 'acked'] } }, data: { status: 'resolved' } });
  if (r.count) c.emit({ type: 'alert' });
}

/** Waiters who have checked in for this working day and not checked out. */
export async function onShiftWaiters(c: Ctx) {
  const rows = await c.db.attendance.findMany({ where: { dayKey: c.workDay(), checkInAt: { not: null }, checkOutAt: null, staff: { role: 'waiter', active: true } }, include: { staff: true } });
  return rows.map((r) => r.staff);
}
/**
 * ORD-01. (1) The waiter already serving this table, (2) on-shift waiters whose section includes it,
 * (3) any on-shift waiter. Within a group: fewest active tables, then whoever was alerted longest ago.
 */
export async function chooseWaiter(c: Ctx, tableId: string | null, currentWaiterId?: string | null, exclude: string[] = []) {
  const pool = (await onShiftWaiters(c)).filter((s) => !exclude.includes(s.id));
  if (!pool.length) return null;
  const current = pool.find((s) => s.id === currentWaiterId);
  if (current) return current;
  const section = tableId ? new Set((await c.db.sectionAssignment.findMany({ where: { tableId } })).map((x) => x.staffId)) : new Set<string>();
  const group = pool.some((s) => section.has(s.id)) ? pool.filter((s) => section.has(s.id)) : pool;
  const load = await c.db.tableSession.groupBy({ by: ['waiterStaffId'], where: { status: { not: 'closed' }, waiterStaffId: { in: group.map((s) => s.id) } }, _count: true });
  const last = await c.db.alert.groupBy({ by: ['targetStaffId'], where: { targetStaffId: { in: group.map((s) => s.id) } }, _max: { createdAt: true } });
  const tables = (id: string) => load.find((l) => l.waiterStaffId === id)?._count ?? 0;
  const seen = (id: string) => last.find((l) => l.targetStaffId === id)?._max.createdAt?.getTime() ?? 0;
  return [...group].sort((a, b) => tables(a.id) - tables(b.id) || seen(a.id) - seen(b.id) || a.id.localeCompare(b.id))[0];
}
/** Rings one waiter (or the manager when nobody is on shift) and logs the push and phone call. */
export async function alertWaiter(c: Ctx, a: Omit<NewAlert, 'targetStaffId' | 'targetRole' | 'dueAt'> & { tableNumber: number | null; items?: number; currentWaiterId?: string | null }) {
  const { tableNumber, items, currentWaiterId, ...rest } = a;
  const w = await chooseWaiter(c, a.tableId ?? null, currentWaiterId);
  const alert = await raiseAlert(c, { ringing: true, priority: 'high', ...rest, targetStaffId: w?.id ?? null, targetRole: w ? null : 'manager', dueAt: w ? c.inSec(c.settings.ackTimeoutSec) : null });
  if (w) await notifyStaff(c, w, alert, tableNumber, items);
  return { alert, waiter: w };
}
async function notifyStaff(c: Ctx, w: { name: string; phone: string }, a: Alert, tableNumber: number | null, items?: number) {
  const msg: Pick<Outgoing, 'type' | 'vars'> = a.kind === 'new_order' && items
    ? { type: 'waiter_new_order', vars: { table: tableNumber ?? '-', items } }
    : { type: 'waiter_alert', vars: { text: a.title } };
  const base = { ...msg, to: w.phone, toName: w.name, payload: { tableNumber, alertId: a.id, kind: a.kind } };
  await sendMessage(c, { ...base, channel: 'push' });
  if (c.settings.callAlerts && a.kind === 'new_order') await sendMessage(c, { ...base, channel: 'voice_call' });
}

/** ORD-04. Unanswered past the limit: next waiter first, then the manager, who keeps it until handled. */
export async function escalateAlerts(ctx: Ctx): Promise<number> {
  const due = await ctx.db.alert.findMany({ where: { status: 'open', dueAt: { lte: ctx.now() } } });
  for (const { id } of due) await ctx.tx(async (c) => {
    const a = await c.db.alert.findUnique({ where: { id } });
    if (!a || a.status !== 'open' || !a.dueAt || a.dueAt > c.now()) return;
    const tried = a.triedStaffIds as string[];
    const next = a.level === 0 ? await chooseWaiter(c, a.tableId, null, tried) : null;
    const upd = await c.db.alert.update({
      where: { id },
      data: next
        ? { level: 1, targetStaffId: next.id, triedStaffIds: [...tried, next.id], dueAt: c.inSec(c.settings.ackTimeoutSec) }
        : { level: 2, targetStaffId: null, targetRole: 'manager', dueAt: null },
    });
    const table = a.tableId ? await c.db.diningTable.findUnique({ where: { id: a.tableId } }) : null;
    if (next) await notifyStaff(c, next, upd, table?.number ?? null);
    else {
      const managers = await c.db.staff.findMany({ where: { role: 'manager', active: true } });
      for (const m of managers) await sendMessage(c, { channel: 'push', type: 'manager_alert', to: m.phone, toName: m.name, vars: { text: `No waiter answered. ${a.title}` }, payload: { tableNumber: table?.number, alertId: id } });
    }
    c.emit({ type: 'alert', sessionId: a.sessionId });
  });
  return due.length;
}

export const isManager = (c: Ctx) => ['owner', 'manager'].includes(c.actor?.role ?? '');
/** Waiters see their own alerts; managers also see everything escalated to them. */
export const alertScope = (c: Ctx): Prisma.AlertWhereInput =>
  isManager(c) ? { OR: [{ targetRole: 'manager' }, { targetRole: 'cashier' }, ...(c.actor!.staffId ? [{ targetStaffId: c.actor!.staffId }] : [])] }
    : c.actor?.role === 'cashier' ? { targetRole: 'cashier' } : { targetStaffId: c.actor?.staffId ?? '-' };

staff('POST /alerts/:id/ack', FLOOR, {}, ({ ctx, params }) => ctx.tx(async (c) => {
  const a = must(await c.db.alert.findUnique({ where: { id: params.id } }), 'Alert not found');
  if (!isManager(c) && a.targetStaffId !== c.actor!.staffId) throw forbidden('This alert went to someone else');
  if (a.status !== 'open') throw conflict('Already accepted');
  const order = a.kind === 'new_order';
  await c.db.alert.update({ where: { id: a.id }, data: { status: order ? 'acked' : 'resolved', ackAt: c.now(), ackByStaffId: c.actor!.staffId, dueAt: null } });
  if (order && a.sessionId && c.actor!.staffId) await c.db.tableSession.update({ where: { id: a.sessionId }, data: { waiterStaffId: c.actor!.staffId } });
  c.emit({ type: 'alert', sessionId: a.sessionId });
  c.emit({ type: 'order', sessionId: a.sessionId });
}));
staff('GET /alerts', FLOOR, {}, async ({ ctx }) => ({ alerts: await ctx.db.alert.findMany({ where: { status: { in: ['open', 'acked'] } }, orderBy: { createdAt: 'desc' }, take: 100 }) }));
