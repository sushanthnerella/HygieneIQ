import type { AuthSession, CameraLink, Outlet, TableSession, User } from '@prisma/client';
import { Ctx, ctxFor, type Actor, type Role } from '../ctx';
import { prisma } from '../db';
import { env } from '../env';
import { ApiError, forbidden } from '../errors';
import { safeEqual, sha256 } from '../crypto';
import type { Route } from './router';

export interface UserCtx { user: User; session: AuthSession; }
/** Our own camera service (link is null, sees every directly connected camera) or one restaurant's camera link (sees only its own). */
export interface VisionCtx { link: CameraLink | null; }
export interface CustomerCtx { c: Ctx; session: TableSession; }

/** Several logins can live in one browser (the demo panel shows four at once); each has its own cookie. */
export function profileOf(req: Request, url = new URL(req.url)): string {
  const p = req.headers.get('x-hiq') || url.searchParams.get('p') || 'main';
  return /^[a-z0-9-]{1,24}$/.test(p) ? p : 'main';
}
export function readCookie(req: Request, name: string): string | undefined {
  return req.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
}
export async function userFromRequest(req: Request, url?: URL): Promise<UserCtx | null> {
  const tok = readCookie(req, `hiq_${profileOf(req, url)}`);
  if (!tok) return null;
  const s = await prisma.authSession.findUnique({ where: { tokenHash: sha256(tok) }, include: { user: true } });
  if (!s || s.expiresAt < new Date()) return null;
  const { user, ...session } = s;
  return { user, session };
}
export async function actorFor(userId: string, outletId: string): Promise<Actor | null> {
  const m = await prisma.membership.findUnique({ where: { userId_outletId: { userId, outletId } }, include: { user: true } });
  if (!m?.active) return null;
  const st = await prisma.staff.findUnique({ where: { outletId_userId: { outletId, userId } } });
  return { userId, name: m.user.name, role: m.role as Role, staffId: st?.id ?? null };
}
export async function customerFromToken(token: string | null): Promise<CustomerCtx> {
  const session = token ? await prisma.tableSession.findUnique({ where: { token } }) : null;
  if (!session) throw new ApiError(401, 'Scan the QR code on your table to start', 'no_session');
  return { c: await ctxFor(session.outletId), session };
}
/** The clock-shifting outlet row for places that need it without a Ctx. */
export type { Outlet };

export async function resolveCtx(req: Request, url: URL, route: Route): Promise<unknown> {
  const { access } = route;
  if (access === 'public') return null;
  if (access === 'customer') return customerFromToken(req.headers.get('x-table-session') ?? url.searchParams.get('ts'));
  if (access === 'vision') {
    const key = req.headers.get('x-camera-link');
    if (key) {
      const link = await prisma.cameraLink.findUnique({ where: { keyHash: sha256(key) } });
      if (!link) throw new ApiError(401, 'This camera link was replaced or removed. Download it again from the Cameras page.', 'unauthorised');
      return { link } satisfies VisionCtx;
    }
    if (!env.visionSecret || !safeEqual(req.headers.get('x-vision-secret') ?? '', env.visionSecret)) throw new ApiError(401, 'Bad vision secret', 'unauthorised');
    return { link: null } satisfies VisionCtx;
  }
  const u = await userFromRequest(req, url);
  if (!u) throw new ApiError(401, 'Sign in to continue', 'unauthorised');
  if (access === 'user') return u;
  if (access === 'platform') {
    if (!u.user.isPlatformAdmin) throw forbidden();
    return u;
  }
  const outletId = u.session.outletId;
  const actor = outletId ? await actorFor(u.user.id, outletId) : null;
  if (!outletId || !actor || !access.includes(actor.role)) throw forbidden();
  const ctx = await ctxFor(outletId, actor);
  if (route.feature && !ctx.features[route.feature]) throw new ApiError(403, 'This module is switched off for your restaurant', 'feature_off');
  return ctx;
}
