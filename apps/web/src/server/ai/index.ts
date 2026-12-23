import type { Ctx } from '../ctx';
import { prisma } from '../db';
import { runTask, type AiOptions, type AiTask } from './provider';

/** Runs a task and records which model answered, how long it took and whether the fallback was used. */
export async function runAi<I, O>(c: Ctx, task: AiTask<I, O>, input: I, opts: AiOptions = {}) {
  const r = await runTask(task, input, c.features.ai ? opts : { ...opts, provider: 'fallback' });
  await prisma.aiRun.create({ data: { outletId: c.outletId, task: task.name, provider: r.provider, model: r.model, latencyMs: r.latencyMs, fallbackUsed: r.fallbackUsed, error: (r.error ?? '').slice(0, 300) } });
  return r;
}
