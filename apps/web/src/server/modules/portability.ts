import { z } from 'zod';
import { open, staff } from '../api/router';
import { ctxFor } from '../ctx';
import { prisma } from '../db';
import { env } from '../env';
import { conflict, forbidden } from '../errors';
import { canTextCodes } from '../messaging/adapters';
import { exportBundle } from '../portability';
import { OWNER } from '../roles';
import { seedMenuAndTables } from '../seed';
import { zName, zPhone } from '../validate';
import { provisionOutlet } from './provision';

/** PORT-01. The phone still has to be proved with a code before anyone gets in. */
open('POST /auth/signup', 'public', { body: z.object({ restaurantName: zName(), ownerName: zName(), phone: zPhone, sampleData: z.boolean().default(false) }), rate: { max: 20, windowSec: 3600 } }, async ({ body }) => {
  if (env.mode === 'onprem') throw forbidden('Sign-up is off on a local install');
  if (!canTextCodes()) throw forbidden('New restaurants are set up by the HygieneIQ team for now. Please contact us.');
  const user = await prisma.user.findUnique({ where: { phone: body.phone }, include: { memberships: { where: { role: 'owner' } } } });
  // Existing owners add another restaurant from support, so a stranger cannot attach outlets to someone's number.
  if (user) throw conflict('This number already has an account. Sign in instead.');
  const { outlet } = await provisionOutlet({ restaurantName: body.restaurantName, ownerName: body.ownerName, ownerPhone: body.phone });
  if (body.sampleData) { await seedMenuAndTables(await ctxFor(outlet.id)); await prisma.outlet.update({ where: { id: outlet.id }, data: { setupComplete: true } }); }
  return { ok: true };
});
staff('POST /portability/export', OWNER, { body: z.object({ passphrase: z.string().min(10, 'Use at least 10 characters').max(200) }) }, async ({ ctx, body }) => {
  await ctx.audit('portability.export', 'Outlet', ctx.outletId);
  const b = await exportBundle(ctx.outletId, body.passphrase);
  return new Response(new Uint8Array(b), { headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="hygieneiq-${ctx.today()}.hiq"`, 'cache-control': 'no-store' } });
});
