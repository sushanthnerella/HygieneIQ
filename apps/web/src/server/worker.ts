import path from 'node:path';
import { localHour } from '@/lib/time';
import { ctxFor, type Ctx } from './ctx';
import { prisma } from './db';
import { dispatchDue } from './messaging';
import { escalateAlerts } from './modules/alerts';
import './modules';
import { createBackup } from './backup';
import { env } from './env';
import { dailyJobs, minuteJobs, onDaily } from './schedule';

const guard = async (what: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error(`[worker] ${what}`, e); } };

export async function tickFast() {
  const due = await prisma.alert.findMany({ where: { status: 'open', dueAt: { not: null } }, distinct: ['outletId'], select: { outletId: true } });
  for (const { outletId } of due) await guard('escalate', async () => escalateAlerts(await ctxFor(outletId)));
  await guard('messages', dispatchDue);
}
export async function runDaily(c: Ctx) {
  for (const j of dailyJobs) {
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
    for (const f of minuteJobs) await guard('minute job', () => f(c));
    await runDaily(c);
  }
}
/** Local PCs back themselves up every night; cloud servers use their host's backups. */
onDaily('backup', 2, async () => { if (env.mode === 'onprem') await createBackup(path.join(env.dataDir, 'backups')); });

/** Each loop waits for its own previous run, so a slow job cannot pile up. */
export function startWorker() {
  const g = globalThis as unknown as { __hiqWorker?: boolean };
  if (g.__hiqWorker) return;
  g.__hiqWorker = true;
  const loop = (f: () => Promise<unknown>, ms: number) => { const go = async () => { await guard('tick', f); setTimeout(go, ms).unref(); }; setTimeout(go, ms).unref(); };
  loop(tickFast, 1000);
  loop(tickSlow, 15_000);
}
