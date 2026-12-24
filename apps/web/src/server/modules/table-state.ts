import type { Prisma } from '@prisma/client';
import type { Ctx } from '../ctx';

export type TableState = 'vacant_clean' | 'occupied' | 'vacated_needs_cleaning' | 'cleaning';
export type StateSource = 'pos' | 'camera' | 'vision' | 'staff' | 'system';

/** An order that still has something on it. Rejected orders and orders with every item cancelled do not count. */
export const LIVE_ORDER = { status: { not: 'CANCELLED' }, items: { some: { status: 'active' } } } satisfies Prisma.OrderWhereInput;
/** Someone is using this table and owes nothing yet: scanned, seated, or everything was cancelled. */
export const emptySessions = (tableId: string) => ({ tableId, status: { not: 'closed' }, orders: { none: LIVE_ORDER } }) satisfies Prisma.TableSessionWhereInput;

/** The one place a table changes state; every change is logged with who or what caused it. */
export async function setTableState(c: Ctx, tableId: string, to: TableState, source: StateSource, extra: { confidence?: number; isOverride?: boolean; aiState?: string } = {}) {
  const t = await c.db.diningTable.findUniqueOrThrow({ where: { id: tableId } });
  if (t.state === to && !extra.isOverride) return false;
  await c.db.diningTable.update({ where: { id: tableId }, data: { state: to, stateSource: source, ...(t.state === to ? {} : { stateSince: c.now() }) } });
  await c.db.tableStateChange.create({ data: { outletId: c.outletId, tableId, fromState: t.state, toState: to, source, actorId: c.actor?.userId ?? null, createdAt: c.now(), ...extra } });
  // The guests have gone. Whoever scans next must start clean, but a guest who only went to wash their hands keeps their cart.
  if (to === 'vacated_needs_cleaning' || to === 'vacant_clean') await c.db.tableSession.updateMany({ where: emptySessions(tableId), data: { lastActiveAt: new Date(0) } });
  c.emit({ type: 'table' });
  return true;
}
