import { z } from 'zod';
import { minutesToClock, localMinutes } from '@/lib/time';
import { open, staff } from '../api/router';
import { ctxFor, type Ctx } from '../ctx';
import { prisma } from '../db';
import { env } from '../env';
import { conflict, forbidden, must } from '../errors';
import { dispatchDue } from '../messaging';
import { MANAGE } from '../roles';
import { DEMO_NAME, DEMO_PHONES } from '../seed/names';
import { vision } from '../vision-client';
import { startSession } from './auth';
import { nightOverride, tableTimers } from './cameras';
import { escalateAlerts } from './alerts';
import { openSession, placeOrder, type CartLine } from './orders';
import { tableUrl } from './outlet';
import { randomToken } from '../crypto';

/** These routes exist only for the demo restaurant, and only when DEMO_MODE=1. */
function only(c: Ctx) { if (!env.demo || !c.outlet.isDemo) throw forbidden('Demo controls work only in the demo restaurant'); }

open('POST /demo/enter', 'public', { body: z.object({ as: z.enum(['owner', 'manager', 'cashier', 'waiter', 'kitchen']) }), rate: { max: 120, windowSec: 60 } }, async ({ body, req, setCookie }) => {
  if (!env.demo) throw forbidden('The demo is not switched on');
  const outlet = must(await prisma.outlet.findFirst({ where: { isDemo: true, name: DEMO_NAME } }), 'The demo restaurant has not been created. Run: pnpm db:seed');
  const user = await prisma.user.findUniqueOrThrow({ where: { phone: DEMO_PHONES[body.as] } });
  await startSession(user, req, setCookie, outlet.id);
});
staff('GET /demo/info', MANAGE, {}, async ({ ctx }) => {
  only(ctx);
  const tables = await ctx.db.diningTable.findMany({ where: { active: true }, orderBy: { number: 'asc' } });
  return { tables: tables.map((t) => ({ id: t.id, number: t.number, state: t.state, path: new URL(tableUrl(ctx.outlet, t)).pathname, onCamera: t.number <= 6 })), clock: minutesToClock(localMinutes(ctx.now(), ctx.tz)), day: ctx.today(), offsetMin: Math.round(ctx.outlet.clockOffsetMs / 60_000), vision: await vision('/health', undefined, 1500).then(() => true, () => false) };
});
staff('POST /demo/order', MANAGE, { body: z.object({ table: z.number().int() }) }, ({ ctx, body }) => {
  only(ctx);
  return ctx.tx(async (c) => {
    const t = must(await c.db.diningTable.findFirst({ where: { number: body.table, active: true } }), 'Table not found');
    const s = await openSession(c, t.id);
    const menu = await c.db.menuItem.findMany({ where: { available: true, archived: false, name: { in: ['Paneer Butter Masala', 'Butter Naan', 'Chicken Dum Biryani', 'Sweet Lassi', 'Dal Tadka', 'Gulab Jamun', 'Chicken 65'] } }, include: { variants: { orderBy: { sort: 'asc' } } } });
    const lines: CartLine[] = menu.sort(() => Math.random() - 0.5).slice(0, 3).map((m) => ({ id: randomToken(6), menuItemId: m.id, variantId: m.variants[0]?.id, addOnIds: [], qty: m.name.includes('Naan') ? 2 : 1, notes: '' }));
    await c.db.tableSession.update({ where: { id: s.id }, data: { cart: { lines } as object } });
    return placeOrder(c, s.id, { idempotencyKey: `demo-${randomToken(6)}`, note: '' });
  });
});
/** Fast-forward: moves only this restaurant's clock, then runs whatever became due. */
staff('POST /demo/clock', MANAGE, { body: z.union([z.object({ minutes: z.number().int().min(1).max(60 * 24 * 14) }), z.object({ reset: z.literal(true) })]) }, async ({ ctx, body }) => {
  only(ctx);
  if ('reset' in body) {
    // Going back in time would put new records before old ones.
    if (await ctx.db.bill.count({ where: { issuedAt: { gt: new Date() } } })) throw conflict('Bills were made at the later time, so the clock cannot go back. Restart the demo to reset it.');
    await prisma.outlet.update({ where: { id: ctx.outletId }, data: { clockOffsetMs: 0 } });
  } else await prisma.outlet.update({ where: { id: ctx.outletId }, data: { clockOffsetMs: { increment: body.minutes * 60_000 } } });
  const c = await ctxFor(ctx.outletId);
  await escalateAlerts(c);
  await tableTimers(c);
  const { runDaily } = await import('../worker');
  await runDaily(c);
  await dispatchDue();
  c.emit({ type: 'clock' });
  return { clock: minutesToClock(localMinutes(c.now(), c.tz)), day: c.today() };
});
staff('POST /demo/scene', MANAGE, { body: z.object({ camera: z.enum(['dining', 'kitchen', 'store']), table: z.number().int().min(1).max(6).optional(), state: z.string().max(20) }) }, async ({ ctx, body }) => {
  only(ctx);
  await vision('/demo/scene', { scope: ctx.outletId, ...body }, 5000);
  // The rat scene counts as night whatever the clock says, so it can be shown at any hour.
  if (body.camera === 'store') await nightOverride.set(ctx.outletId, body.state === 'rat');
});
