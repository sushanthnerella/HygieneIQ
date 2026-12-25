import { z } from 'zod';
import { open, staff } from '../api/router';
import type { UserCtx } from '../api/access';
import { hashSecret } from '../crypto';
import { ctxFor } from '../ctx';
import { prisma } from '../db';
import { env, signupOpen } from '../env';
import { bad, conflict, forbidden } from '../errors';
import { canTextCodes } from '../messaging/adapters';
import { exportBundle } from '../portability';
import { OWNER } from '../roles';
import { seedMenuAndTables } from '../seed';
import { zName, zPhone } from '../validate';
import { hashRecovery, newRecoveryCode, startSession, zEmail, zPassword } from './auth';
import { provisionOutlet } from './provision';

open('GET /auth/options', 'public', {}, () => ({ signup: signupOpen(), byPhone: canTextCodes(), demo: env.demo }));

async function addSamples(outletId: string) {
  await seedMenuAndTables(await ctxFor(outletId));
  await prisma.outlet.update({ where: { id: outletId }, data: { setupComplete: true } });
}
/**
 * PORT-01. Anyone can start a restaurant without our help.
 * With SMS, the phone is proved with a code. Without it, the owner chooses an email and password. Their phone number is then kept only as
 * the restaurant's contact number and is never attached to the login: it was not proved, and tying it to an account would let a stranger
 * register someone else's number and wait for a manager to add that person as staff.
 */
const zSignup = z.object({ restaurantName: zName(), ownerName: zName(), phone: zPhone, email: zEmail.optional(), password: zPassword.optional(), sampleData: z.boolean().default(false) });
open('POST /auth/signup', 'public', { body: zSignup, rate: { max: 20, windowSec: 3600 } }, async ({ body, req, setCookie }) => {
  if (env.mode === 'onprem') throw forbidden('Sign-up is off on a local install');
  if (!signupOpen()) throw forbidden('New restaurants are set up by the HygieneIQ team for now. Please contact us.');
  if (canTextCodes() && !body.email) {
    // Existing owners add another restaurant after signing in, so a stranger cannot attach outlets to someone's number.
    if (await prisma.user.findUnique({ where: { phone: body.phone } })) throw conflict('This number already has an account. Sign in instead.');
    const { outlet } = await provisionOutlet({ restaurantName: body.restaurantName, ownerName: body.ownerName, ownerPhone: body.phone, phone: body.phone });
    if (body.sampleData) await addSamples(outlet.id);
    return { ok: true, signedIn: false };
  }
  if (!body.email || !body.password) throw bad('Enter an email and a password');
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('This email already has an account. Sign in instead.');
  const recoveryCode = newRecoveryCode();
  const { outlet, user } = await provisionOutlet({ restaurantName: body.restaurantName, ownerName: body.ownerName, phone: body.phone, owner: { email: body.email, passwordHash: await hashSecret(body.password), recoveryHash: await hashRecovery(recoveryCode) } });
  if (body.sampleData) await addSamples(outlet.id);
  await startSession(user, req, setCookie, outlet.id);
  return { ok: true, signedIn: true, recoveryCode };
});

/** PLT-01: an owner adds another restaurant to the same business, then switches between them from the menu. */
const MAX_OUTLETS = 25;
const zOutlet = z.object({ name: zName(), sampleData: z.boolean().default(false) });
open<typeof zOutlet, UserCtx>('POST /me/outlets', 'user', { body: zOutlet, rate: { max: 20, windowSec: 3600 } }, async ({ ctx, body }) => {
  if (env.mode === 'onprem') throw forbidden('This local install holds one restaurant');
  const owned = await prisma.membership.findMany({ where: { userId: ctx.user.id, role: 'owner', active: true }, include: { outlet: true } });
  const cur = owned.find((m) => m.outletId === ctx.session.outletId);
  if (!cur || cur.outlet.isDemo) throw forbidden('Only the owner can add a restaurant');
  if (owned.length >= MAX_OUTLETS) throw conflict(`One owner can have up to ${MAX_OUTLETS} restaurants here`);
  const { outlet } = await provisionOutlet({ restaurantName: body.name, ownerName: ctx.user.name, ownerId: ctx.user.id, organisationId: cur.outlet.organisationId });
  if (body.sampleData) await addSamples(outlet.id);
  await prisma.authSession.update({ where: { id: ctx.session.id }, data: { outletId: outlet.id } });
  return { ok: true, outletId: outlet.id };
});
staff('POST /portability/export', OWNER, { body: z.object({ passphrase: z.string().min(10, 'Use at least 10 characters').max(200) }) }, async ({ ctx, body }) => {
  await ctx.audit('portability.export', 'Outlet', ctx.outletId);
  const b = await exportBundle(ctx.outletId, body.passphrase);
  return new Response(new Uint8Array(b), { headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="hygieneiq-${ctx.today()}.hiq"`, 'cache-control': 'no-store' } });
});
