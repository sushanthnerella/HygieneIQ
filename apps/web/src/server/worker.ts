import { ctxFor, type Ctx } from './ctx';
import { prisma } from './db';
import { dispatchDue } from './messaging';
import { escalateAlerts } from './modules/alerts';
import './modules';

/** Work every tick, for outlets that have something waiting. */
const everyMinute: ((c: Ctx) => Promise<unknown>)[] = [];
/** Runs once per outlet per local day, on the first tick after `hour`. */
const daily: { name: string; hour: number; run(c: Ctx): Promise<unknown> }[] = [];
export const onMinute = (f: (c: Ctx) => Promise<unknown>) => void everyMinute.push(f);
export const onDaily = (name: string, hour: number, run: (c: Ctx) => Promise<unknown>) => void daily.push({ name, hour, run });

const guard = async (what: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error(`[worker] ${what}`, e); } };

export async function tickFast() {
  const due = await prisma.alert.findMany({ where: { status: 'open', dueAt: { not: null } }, distinct: ['outletId'], select: { outletId: true } });
  for (const { outletId } of due) await guard('escalate', async () => escalateAlerts(await ctxFor(outletId)));
  await guard('messages', dispatchDue);
}
export async function runDaily(c: Ctx) {
  const { localHour } = await import('@/lib/time');
  for (const j of daily) {
    if (localHour(c.now(), c.tz) < j.hour) continue;
    const key = c.today();
    // The unique row is the lock: if it exists, today's run already happened.
    const claimed = await prisma.jobRun.create({ data: { outletId: c.outletId, name: j.name, key } }).then(() => true, () => false);
    if (claimed) await guard(j.name, () => j.run(c));
  }
}
export async function tickSlow() {
  for (const { id } of await prisma.outlet.findMany({ where: { setupComplete: true }, select: { id: true } })) {
    const c = await ctxFor(id);
    for (const f of everyMinute) await guard('minute job', () => f(c));
    await runDaily(c);
  }
}
/** Each loop waits for its own previous run, so a slow job cannot pile up. */
export function startWorker() {
  const g = globalThis as unknown as { __hiqWorker?: boolean };
  if (g.__hiqWorker) return;
  g.__hiqWorker = true;
  const loop = (f: () => Promise<unknown>, ms: number) => { const go = async () => { await guard('tick', f); setTimeout(go, ms).unref(); }; setTimeout(go, ms).unref(); };
  loop(tickFast, 1000);
  loop(tickSlow, 15_000);
}
