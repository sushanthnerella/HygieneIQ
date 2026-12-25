import fs from 'node:fs/promises';
import path from 'node:path';
import { dayKey, localHour } from '@/lib/time';
import { ctxFor, type Ctx } from './ctx';
import { prisma } from './db';
import { dispatchDue } from './messaging';
import { escalateAlerts } from './modules/alerts';
import './modules';
import { createBackup } from './backup';
import { env } from './env';
import { withLock } from './kv';
import { log } from './log';
import { dailyJobs, minuteJobs } from './schedule';

const guard = async (what: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { log.error('background job failed', { job: what, err: e }); } };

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
  await guard('backup', () => nightlyBackup());
  for (const { id } of await prisma.outlet.findMany({ where: { setupComplete: true }, select: { id: true } })) {
    const c = await ctxFor(id);
    for (const f of minuteJobs) await guard('minute job', () => f(c));
    await runDaily(c);
  }
}
let lastTry = 0;
/** The whole server's database and files, once a night after 2 AM India time. Postgres is backed up by its host. A failed try is repeated an hour later. */
export async function nightlyBackup(now = new Date()) {
  if (env.demo || !process.env.DATABASE_URL?.startsWith('file:') || localHour(now, 'Asia/Kolkata') < 2 || now.getTime() - lastTry < 3_600_000) return;
  const dir = path.join(env.dataDir, 'backups'), mark = path.join(dir, '.last-night'), day = dayKey(now, 'Asia/Kolkata');
  if ((await fs.readFile(mark, 'utf8').catch(() => '')) === day) return;
  lastTry = now.getTime();
  await createBackup(dir);
  await fs.writeFile(mark, day);
}

/** Each loop waits for its own previous run, so a slow job cannot pile up. */
export function startWorker() {
  const g = globalThis as unknown as { __hiqWorker?: boolean };
  if (g.__hiqWorker) return;
  g.__hiqWorker = true;
  const loop = (f: () => Promise<unknown>, ms: number) => { const go = async () => { await guard('tick', f); setTimeout(go, ms).unref(); }; setTimeout(go, ms).unref(); };
  // With several servers, only the one holding the lock works; if it dies another takes over within 15 seconds.
  loop(() => withLock('worker-fast', tickFast), 1000);
  loop(() => withLock('worker-slow', tickSlow), 15_000);
}
