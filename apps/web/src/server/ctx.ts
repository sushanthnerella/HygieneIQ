import type { Outlet, PrismaClient } from '@prisma/client';
import { dayKey } from '@/lib/time';
import { publish, type BusEvent } from './bus';
import { prisma, scopedDb, type Db } from './db';
import { must } from './errors';
import { parseFeatures, parseSettings, type Features, type Settings } from './settings';

export type Role = 'owner' | 'manager' | 'cashier' | 'waiter' | 'kitchen' | 'consultant';
export interface Actor { userId: string; name: string; role: Role; staffId: string | null; }

/** Everything a service function needs: one outlet's data, its clock, settings, events and audit trail. */
export class Ctx {
  readonly settings: Settings;
  readonly features: Features;
  private pending: BusEvent[] | null = null;
  private after: (() => void)[] | null = null;

  constructor(readonly outlet: Outlet, readonly db: Db, readonly actor: Actor | null, private root: PrismaClient | null) {
    this.settings = parseSettings(outlet.settings);
    this.features = parseFeatures(outlet.features);
  }
  get outletId() { return this.outlet.id; }
  get tz() { return this.outlet.timezone; }
  now() { return new Date(Date.now() + this.outlet.clockOffsetMs); }
  today() { return dayKey(this.now(), this.tz); }
  inSec(sec: number) { return new Date(this.now().getTime() + sec * 1000); }

  /** Runs fn in one DB transaction; events are published only after it commits. Nested calls join. */
  async tx<T>(fn: (c: Ctx) => Promise<T>): Promise<T> {
    if (!this.root) return fn(this);
    const pending: BusEvent[] = [], after: (() => void)[] = [];
    const out = await this.root.$transaction(async (db) => {
      const c = new Ctx(this.outlet, db, this.actor, null);
      c.pending = pending;
      c.after = after;
      return fn(c);
    }, { maxWait: 30_000, timeout: 30_000 });
    pending.forEach((e) => publish(this.outletId, e));
    after.forEach((f) => f());
    return out;
  }
  emit(e: BusEvent) {
    if (this.pending) this.pending.push(e);
    else publish(this.outletId, e);
  }
  /** Side work such as printing: starts only once the data is safely saved. */
  afterCommit(f: () => void) { if (this.after) this.after.push(f); else f(); }
  async audit(action: string, entity: string, entityId: string, before?: unknown, after?: unknown, actor = this.actor) {
    await this.db.auditLog.create({
      data: {
        outletId: this.outletId, actorId: actor?.userId ?? null, actorName: actor ? `${actor.name} (${actor.role})` : 'System',
        action, entity, entityId, before: (before ?? undefined) as object, after: (after ?? undefined) as object,
      },
    });
  }
  as(actor: Actor | null) { return new Ctx(this.outlet, this.db, actor, this.root); }
}

export async function ctxFor(outletId: string, actor: Actor | null = null): Promise<Ctx> {
  const outlet = must(await prisma.outlet.findUnique({ where: { id: outletId } }), 'Restaurant not found');
  const db = scopedDb(outletId);
  return new Ctx(outlet, db, actor, db);
}
