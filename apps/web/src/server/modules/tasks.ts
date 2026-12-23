import type { Task } from '@prisma/client';
import type { Ctx } from '../ctx';

/** Corrective actions from checklists, complaints and camera events all land in one list (CMP-04). */
export async function createTask(c: Ctx, t: Pick<Task, 'title' | 'source'> & Partial<Pick<Task, 'detail' | 'sourceId' | 'severity' | 'dueAt'>>): Promise<Task> {
  const hours = { high: 4, medium: 24, low: 72 }[t.severity ?? 'medium'] ?? 24;
  const r = await c.db.task.create({ data: { dueAt: c.inSec(hours * 3600), ...t, outletId: c.outletId, createdAt: c.now() } });
  c.emit({ type: 'compliance' });
  return r;
}
