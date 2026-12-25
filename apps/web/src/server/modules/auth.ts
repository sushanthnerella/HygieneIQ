import { z } from 'zod';
import { randomInt } from 'node:crypto';
import type { User } from '@prisma/client';
import { ctxFor } from '../ctx';
import { hashSecret, needsRehash, randomDigits, randomToken, sha256, verifySecret } from '../crypto';
import { prisma } from '../db';
import { env } from '../env';
import { bad, forbidden } from '../errors';
import { json, open, rateLimit } from '../api/router';
import { profileOf, userFromRequest, type UserCtx } from '../api/access';
import { canTextCodes } from '../messaging/adapters';
import { zName, zPhone } from '../validate';

export const zPassword = z.string().min(10, 'Use at least 10 characters').max(200);
export const zEmail = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email'));
const SESSION_DAYS = 30;
const MAX_TRIES = 5;

/** A six-digit code valid for 10 minutes. Managers can also issue one for staff (works without SMS). */
export async function createOtp(phone: string): Promise<string> {
  const code = env.demo ? '123456' : randomDigits(6);
  await prisma.otpChallenge.create({ data: { phone, codeHash: sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + 600_000) } });
  return code;
}
type Sender = (phone: string, code: string) => Promise<void>;
let sendOtp: Sender = async () => {};
export const setOtpSender = (s: Sender) => { sendOtp = s; };

export async function startSession(user: User, req: Request, setCookie: (v: string) => void, outletId?: string) {
  const memberships = await prisma.membership.findMany({ where: { userId: user.id, active: true }, orderBy: { createdAt: 'asc' } });
  const tok = randomToken(32);
  await prisma.authSession.create({
    data: { tokenHash: sha256(tok), userId: user.id, outletId: outletId ?? memberships[0]?.outletId ?? null, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) },
  });
  const secure = env.publicUrl.startsWith('https://') && env.mode === 'cloud' ? '; Secure' : '';
  setCookie(`hiq_${profileOf(req)}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}`);
}

open('POST /auth/otp/request', 'public', { body: z.object({ phone: zPhone }), rate: { max: 60, windowSec: 60 } }, async ({ body }) => {
  await rateLimit(`otp ${body.phone}`, 10, 600);
  // Without SMS, a new code would only cancel the one their manager is showing them.
  if (!canTextCodes()) return { ok: true, texted: false };
  const user = await prisma.user.findUnique({ where: { phone: body.phone } });
  if (user) await sendOtp(body.phone, await createOtp(body.phone));
  return { ok: true, texted: true, demoCode: env.demo ? '123456' : undefined };
});

open('POST /auth/otp/verify', 'public', { body: z.object({ phone: zPhone, code: z.string().trim().length(6, 'Enter the 6-digit code') }), rate: { max: 100, windowSec: 60 } }, async ({ body, req, setCookie }) => {
  const wrong = bad('That code is wrong or has expired', 'bad_code');
  const ch = await prisma.otpChallenge.findFirst({ where: { phone: body.phone, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
  if (!ch || ch.attempts >= MAX_TRIES) throw wrong;
  // Count the try before checking it, so parallel guesses cannot exceed the limit.
  const claimed = await prisma.otpChallenge.updateMany({ where: { id: ch.id, attempts: { lt: MAX_TRIES }, usedAt: null }, data: { attempts: { increment: 1 } } });
  if (!claimed.count || ch.codeHash !== sha256(`${body.phone}:${body.code}`)) throw wrong;
  await prisma.otpChallenge.update({ where: { id: ch.id }, data: { usedAt: new Date() } });
  const user = await prisma.user.findUnique({ where: { phone: body.phone } });
  if (!user) throw wrong;
  await startSession(user, req, setCookie);
  const m = await prisma.membership.findFirst({ where: { userId: user.id, active: true } });
  if (m) await (await ctxFor(m.outletId, { userId: user.id, name: user.name, role: m.role as never, staffId: null })).audit('auth.login', 'User', user.id, undefined, { method: 'otp' });
  return { ok: true, role: m?.role ?? (user.isPlatformAdmin ? 'platform' : null) };
});

open('POST /auth/login', 'public', { body: z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(200) }), rate: { max: 30, windowSec: 60 } }, async ({ body, req, setCookie }) => {
  await rateLimit(`pw ${body.email}`, 10, 600);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!(await verifySecret(body.password, user?.passwordHash)) || !user) throw bad('Email or password is wrong', 'bad_login');
  if (needsRehash(user.passwordHash!)) await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashSecret(body.password) } });
  await startSession(user, req, setCookie);
  const m = await prisma.membership.findFirst({ where: { userId: user.id, active: true } });
  if (m) await (await ctxFor(m.outletId, { userId: user.id, name: user.name, role: m.role as never, staffId: null })).audit('auth.login', 'User', user.id, undefined, { method: 'password' });
  return { ok: true, role: m?.role ?? (user.isPlatformAdmin ? 'platform' : null) };
});

/**
 * No email or SMS service is needed to get back in: the owner writes this down at sign-up. 20 characters from a set of 31
 * is about 99 bits, so it cannot be guessed. Letters and digits that look alike are left out.
 */
export function newRecoveryCode(): string {
  const set = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => set[randomInt(set.length)]).join('')).join('-');
}
const plainCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashRecovery = (code: string) => hashSecret(plainCode(code));

const zRecover = z.object({ email: zEmail, code: z.string().max(60), password: zPassword });
open('POST /auth/recover', 'public', { body: zRecover, rate: { max: 20, windowSec: 600 } }, async ({ body, req, setCookie }) => {
  await rateLimit(`recover ${body.email}`, 5, 600);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user || !(await verifySecret(plainCode(body.code), user.recoveryHash))) throw bad('That email and recovery code do not match', 'bad_recovery');
  const recoveryCode = newRecoveryCode();
  // A used code is spent, and anyone else who was signed in is signed out.
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashSecret(body.password), recoveryHash: await hashRecovery(recoveryCode) } }),
    prisma.authSession.deleteMany({ where: { userId: user.id } }),
  ]);
  await startSession(user, req, setCookie);
  for (const m of await prisma.membership.findMany({ where: { userId: user.id, active: true } })) await (await ctxFor(m.outletId, { userId: user.id, name: user.name, role: m.role as never, staffId: null })).audit('auth.password_recovered', 'User', user.id);
  return { ok: true, recoveryCode };
});
open<undefined, UserCtx>('POST /me/recovery-code', 'user', {}, async ({ ctx }) => {
  if (!ctx.user.email || !ctx.user.passwordHash) throw bad('Save an email and password first', 'no_password');
  const recoveryCode = newRecoveryCode();
  await prisma.user.update({ where: { id: ctx.user.id }, data: { recoveryHash: await hashRecovery(recoveryCode) } });
  return { recoveryCode };
});

open('POST /auth/logout', 'public', {}, async ({ req, setCookie }) => {
  const u = await userFromRequest(req);
  if (u) await prisma.authSession.delete({ where: { id: u.session.id } });
  setCookie(`hiq_${profileOf(req)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return json({ ok: true });
});

open<undefined, UserCtx>('GET /me', 'user', {}, async ({ ctx: { user, session } }) => {
  const ms = await prisma.membership.findMany({ where: { userId: user.id, active: true }, include: { outlet: true }, orderBy: { createdAt: 'asc' } });
  const cur = ms.find((m) => m.outletId === session.outletId);
  const staff = cur ? await prisma.staff.findUnique({ where: { outletId_userId: { outletId: cur.outletId, userId: user.id } } }) : null;
  return {
    user: { id: user.id, name: user.name, phone: user.phone, email: user.email, locale: user.locale, isPlatformAdmin: user.isPlatformAdmin, hasPassword: !!user.passwordHash, hasRecovery: !!user.recoveryHash },
    role: cur?.role ?? null, staffId: staff?.id ?? null, hasPin: !!cur?.pinHash,
    outlet: cur ? { id: cur.outlet.id, name: cur.outlet.name, isDemo: cur.outlet.isDemo, setupComplete: cur.outlet.setupComplete, features: cur.outlet.features, timezone: cur.outlet.timezone, clockOffsetMs: cur.outlet.clockOffsetMs } : null,
    outlets: ms.map((m) => ({ id: m.outletId, name: m.outlet.name, role: m.role })), mode: env.mode, demo: env.demo,
  };
});

open<z.ZodType<{ outletId: string }>, UserCtx>('POST /me/outlet', 'user', { body: z.object({ outletId: z.string() }) }, async ({ ctx, body }) => {
  const m = await prisma.membership.findUnique({ where: { userId_outletId: { userId: ctx.user.id, outletId: body.outletId } } });
  if (!m?.active) throw forbidden();
  await prisma.authSession.update({ where: { id: ctx.session.id }, data: { outletId: body.outletId } });
});

const mePatch = z.object({ name: zName().optional(), locale: z.enum(['en', 'hi', 'te']).optional(), email: zEmail.optional(), password: zPassword.optional() });
open<typeof mePatch, UserCtx>('PATCH /me', 'user', { body: mePatch }, async ({ ctx, body }) => {
  const { password, ...rest } = body;
  await prisma.user.update({ where: { id: ctx.user.id }, data: { ...rest, ...(password ? { passwordHash: await hashSecret(password) } : {}) } });
});
