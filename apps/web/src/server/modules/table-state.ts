import type { Ctx } from '../ctx';

export type TableState = 'vacant_clean' | 'occupied' | 'vacated_needs_cleaning' | 'cleaning';
export type StateSource = 'pos' | 'camera' | 'vision' | 'staff' | 'system';

/** The one place a table changes state; every change is logged with who or what caused it. */
export async function setTableState(c: Ctx, tableId: string, to: TableState, source: StateSource, extra: { confidence?: number; isOverride?: boolean; aiState?: string } = {}) {
  const t = await c.db.diningTable.findUniqueOrThrow({ where: { id: tableId } });
  if (t.state === to && !extra.isOverride) return false;
  await c.db.diningTable.update({ where: { id: tableId }, data: { state: to, stateSource: source, ...(t.state === to ? {} : { stateSince: c.now() }) } });
  await c.db.tableStateChange.create({ data: { outletId: c.outletId, tableId, fromState: t.state, toState: to, source, actorId: c.actor?.userId ?? null, createdAt: c.now(), ...extra } });
  c.emit({ type: 'table' });
  return true;
}
