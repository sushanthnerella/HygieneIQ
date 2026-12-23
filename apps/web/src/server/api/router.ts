import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Ctx, Role } from '../ctx';
import { ApiError } from '../errors';
import type { Features } from '../settings';

export interface Req<B = unknown, C = Ctx> {
  ctx: C; params: Record<string, string>; query: URLSearchParams; body: B; req: Request; ip: string; setCookie(v: string): void;
}
interface Base { method: string; pattern: string; body?: z.ZodType; feature?: keyof Features; rate?: { max: number; windowSec: number } }
export interface Route extends Base {
  /** public: no login. customer: table-session token. user: any login. vision: shared secret. Role list: staff of the selected outlet. */
  access: 'public' | 'customer' | 'user' | 'vision' | 'platform' | readonly Role[];
  handler(r: Req<never, never>): Promise<unknown> | unknown;
}
export const routes: Route[] = [];

type Out<S> = S extends z.ZodType ? z.output<S> : undefined;
interface Opts<S extends z.ZodType | undefined> { body?: S; feature?: keyof Features; rate?: { max: number; windowSec: number } }

/** Registers a staff route; the handler gets a tenant-scoped ctx. */
export function staff<S extends z.ZodType | undefined = undefined>(
  spec: string, access: readonly Role[], opts: Opts<S>, handler: (r: Req<Out<S>, Ctx>) => unknown,
) { add(spec, access, opts, handler as Route['handler']); }

/** Registers a route whose ctx is resolved some other way (or is null for `public` and `user`). */
export function open<S extends z.ZodType | undefined = undefined, C = null>(
  spec: string, access: 'public' | 'customer' | 'user' | 'vision' | 'platform', opts: Opts<S>, handler: (r: Req<Out<S>, C>) => unknown,
) { add(spec, access, opts, handler as Route['handler']); }

function add(spec: string, access: Route['access'], opts: Opts<z.ZodType | undefined>, handler: Route['handler']) {
  const [method, pattern] = spec.split(' ');
  routes.push({ method, pattern, access, handler, ...opts });
}

export function match(method: string, path: string): { route: Route; params: Record<string, string> } | null {
  const segs = path.split('/').filter(Boolean);
  let best: { route: Route; params: Record<string, string>; wild: number } | null = null;
  for (const route of routes) {
    if (route.method !== method) continue;
    const ps = route.pattern.split('/').filter(Boolean);
    if (ps.length !== segs.length) continue;
    const params: Record<string, string> = {};
    if (!ps.every((p, i) => (p[0] === ':' ? ((params[p.slice(1)] = decodeURIComponent(segs[i])), true) : p === segs[i]))) continue;
    const wild = Object.keys(params).length;
    if (!best || wild < best.wild) best = { route, params, wild };
  }
  return best;
}

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data ?? { ok: true }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}
export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) return json({ error: e.message, code: e.code, details: e.details }, e.status);
  if (e instanceof z.ZodError) {
    const i = e.issues[0];
    return json({ error: i ? `${i.path.join('.') || 'input'}: ${i.message}` : 'Invalid input', code: 'validation', details: e.issues }, 400);
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2025') return json({ error: 'Not found', code: 'not_found' }, 404);
    if (e.code === 'P2002') return json({ error: 'That already exists', code: 'duplicate' }, 409);
  }
  console.error('[api]', e);
  return json({ error: 'Something went wrong. Try again.', code: 'internal' }, 500);
}

const g = globalThis as unknown as { __hiqBuckets?: Map<string, { n: number; reset: number }> };
const buckets = (g.__hiqBuckets ??= new Map());
export function rateLimit(key: string, max: number, windowSec: number) {
  const now = Date.now();
  if (buckets.size > 20_000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowSec * 1000 }); return; }
  if (++b.n > max) throw new ApiError(429, 'Too many requests. Wait a minute and try again.', 'rate_limited');
}
