import type { Outlet, PrismaClient } from '@prisma/client';
import { addDays, dayKey, localMinutes, zonedTime } from '@/lib/time';
import { publish, type BusEvent } from './bus';
import { isPostgres, prisma, scopedDb, type Db } from './db';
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
  /** The calendar date: for invoices, expiry dates and legal deadlines. */
  today() { return dayKey(this.now(), this.tz); }
  /** The working day a moment belongs to: for shifts, checklists, ticket numbers and the till. */
  dayOf(at: Date) { return dayKey(new Date(at.getTime() - this.settings.dayStartMin * 60_000), this.tz); }
  workDay() { return this.dayOf(this.now()); }
  /** Minutes since the working day's own midnight, so 12:20 AM is 1460, not 20. */
  workMinutes() { const m = localMinutes(this.now(), this.tz); return m < this.settings.dayStartMin ? m + 1440 : m; }
  dayRange(from: string, to = from) { return { gte: zonedTime(from, this.settings.dayStartMin, this.tz), lt: zonedTime(addDays(to, 1), this.settings.dayStartMin, this.tz) }; }
  inSec(sec: number) { return new Date(this.now().getTime() + sec * 1000); }

  /** Runs fn in one DB transaction; events are published only after it commits. Nested calls join. */
  async tx<T>(fn: (c: Ctx) => Promise<T>): Promise<T> {
    if (!this.root) return fn(this);
    const pending: BusEvent[] = [], after: (() => void)[] = [];
    const out = await this.root.$transaction(async (db) => {
      // SQLite runs one transaction at a time, and the code relies on it: invoice numbers, stock and split bills. On Postgres, give each
      // restaurant the same guarantee with a lock that ends with the transaction. Other restaurants are not held up.
      if (isPostgres()) await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${this.outletId}, 0))`;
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
