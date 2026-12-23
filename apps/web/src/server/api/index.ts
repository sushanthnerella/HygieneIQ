import { prisma } from '../db';
import { env } from '../env';
import { ApiError, notFound } from '../errors';
import { errorResponse, json, match, open, rateLimit } from './router';
import { resolveCtx } from './access';
import '../modules';

const MAX_BODY = 12 * 1024 * 1024;

open('GET /health', 'public', {}, async () => {
  const db = await prisma.outlet.count().then(() => true, () => false);
  return json({ ok: db, db, mode: env.mode, demo: env.demo, version: '2.0.0' }, db ? 200 : 503);
});

export async function handleApi(req: Request): Promise<Response> {
  const cookies: string[] = [];
  try {
    const url = new URL(req.url);
    const m = match(req.method, url.pathname.replace(/^\/api/, ''));
    if (!m) throw notFound('No such API route');
    // Browsers cannot add custom headers cross-site without CORS approval, so this blocks CSRF.
    // Provider webhooks and the vision service authenticate with their own signature instead.
    if (req.method !== 'GET' && !m.route.pattern.startsWith('/webhooks') && m.route.access !== 'vision' && !req.headers.get('x-hiq'))
      throw new ApiError(403, 'Missing request header', 'csrf');
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
    if (m.route.rate) rateLimit(`${m.route.method} ${m.route.pattern} ${ip}`, m.route.rate.max, m.route.rate.windowSec);
    const ctx = await resolveCtx(req, url, m.route);
    let body: unknown;
    if (req.method !== 'GET') {
      if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new ApiError(413, 'That file is too large (max 8 MB)', 'too_large');
      const raw = await req.text();
      if (raw.length > MAX_BODY) throw new ApiError(413, 'That file is too large (max 8 MB)', 'too_large');
      if (m.route.body) {
        try { body = m.route.body.parse(raw ? JSON.parse(raw) : {}); }
        catch (e) { throw e instanceof SyntaxError ? new ApiError(400, 'Invalid JSON', 'bad_json') : e; }
      } else body = raw;
    }
    const out = await m.route.handler({ ctx, params: m.params, query: url.searchParams, body, req, ip, setCookie: (v: string) => void cookies.push(v) } as never);
    const res = out instanceof Response ? out : json(out);
    cookies.forEach((c) => res.headers.append('set-cookie', c));
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
