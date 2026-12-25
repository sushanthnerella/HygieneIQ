import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { log } from './log';

/**
 * Short-lived shared state: rate limits, cached menus, what the cameras last saw, locks and live events.
 * With one server it lives in this process. Set REDIS_URL and every server shares it, so any of them can answer any request.
 */
export interface Kv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Counts up; the time limit starts at the first count. */
  incr(key: string, ttlSec: number): Promise<number>;
  addAll(key: string, counts: Record<string, number>, ttlSec: number): Promise<void>;
  counts(key: string): Promise<Record<string, number>>;
  /** True if we now hold (or still hold) the lock. */
  lock(key: string, owner: string, ttlMs: number): Promise<boolean>;
  unlock(key: string, owner: string): Promise<void>;
}

export class MemoryKv implements Kv {
  private m = new Map<string, { v: string | number | Map<string, number>; until: number }>();
  private live(key: string) { const e = this.m.get(key); if (e && e.until <= Date.now()) { this.m.delete(key); return undefined; } return e; }
  private put(key: string, v: string | number | Map<string, number>, ttlSec: number) {
    if (this.m.size > 50_000) for (const [k, e] of this.m) if (e.until <= Date.now()) this.m.delete(k);
    this.m.set(key, { v, until: Date.now() + ttlSec * 1000 });
  }
  async get(key: string) { const v = this.live(key)?.v; return v === undefined ? null : String(v); }
  async set(key: string, value: string, ttlSec: number) { this.put(key, value, ttlSec); }
  async del(key: string) { this.m.delete(key); }
  async incr(key: string, ttlSec: number) { const e = this.live(key); if (!e) { this.put(key, 1, ttlSec); return 1; } return (e.v = (e.v as number) + 1); }
  async addAll(key: string, counts: Record<string, number>, ttlSec: number) {
    if (!this.live(key)) this.put(key, new Map(), ttlSec);
    const h = this.m.get(key)!.v as Map<string, number>;
    for (const [f, n] of Object.entries(counts)) h.set(f, (h.get(f) ?? 0) + n);
  }
  async counts(key: string) { return Object.fromEntries((this.live(key)?.v as Map<string, number> | undefined) ?? []); }
  async lock(key: string, owner: string, ttlMs: number) { const e = this.live(key); if (e && e.v !== owner) return false; this.put(key, owner, ttlMs / 1000); return true; }
  async unlock(key: string, owner: string) { if (this.live(key)?.v === owner) this.m.delete(key); }
}

export class RedisKv implements Kv {
  constructor(private r: Redis) {}
  get(key: string) { return this.r.get(key); }
  async set(key: string, value: string, ttlSec: number) { await this.r.set(key, value, 'PX', Math.max(1, Math.round(ttlSec * 1000))); }
  async del(key: string) { await this.r.del(key); }
  async incr(key: string, ttlSec: number) {
    // In one step, so a crash between the two cannot leave a limit that never ends.
    return Number(await this.r.eval("local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end return n", 1, key, Math.round(ttlSec * 1000)));
  }
  async addAll(key: string, counts: Record<string, number>, ttlSec: number) {
    const p = this.r.pipeline();
    for (const [f, n] of Object.entries(counts)) p.hincrby(key, f, n);
    await p.expire(key, ttlSec).exec();
  }
  async counts(key: string) { return Object.fromEntries(Object.entries(await this.r.hgetall(key)).map(([k, v]) => [k, Number(v)])); }
  async lock(key: string, owner: string, ttlMs: number) {
    return Number(await this.r.eval("local v = redis.call('GET', KEYS[1]) if v and v ~= ARGV[1] then return 0 end redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]) return 1", 1, key, owner, ttlMs)) === 1;
  }
  async unlock(key: string, owner: string) { await this.r.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, key, owner); }
}

export function connectRedis(url: string, name: string): Redis {
  const r = new Redis(url, { connectionName: `hygieneiq-${name}`, maxRetriesPerRequest: 1, connectTimeout: 3000, commandTimeout: name === 'events' ? undefined : 2000, retryStrategy: (n) => Math.min(n * 200, 3000) });
  let down = false;
  r.on('error', (err) => { if (!down) log.error('redis is not reachable', { err, connection: name }); down = true; });
  r.on('ready', () => { if (down) log.info('redis is back', { connection: name }); down = false; });
  return r;
}

const g = globalThis as unknown as { __hiqKv?: Kv; __hiqId?: string; __hiqRedis?: Redis };
/** This server's name among several. */
export const instanceId = (g.__hiqId ??= randomUUID());
export const redis = (): Redis | null => (process.env.REDIS_URL ? (g.__hiqRedis ??= connectRedis(process.env.REDIS_URL, 'main')) : null);
export function kv(): Kv {
  const r = redis();
  return (g.__hiqKv ??= r ? new RedisKv(r) : new MemoryKv());
}

/** Runs fn on one server at a time. If another holds the lock, returns undefined at once. The lock is renewed while fn works and ends by itself if this server dies. */
export async function withLock<T>(name: string, fn: () => Promise<T>, ttlMs = 15_000): Promise<T | undefined> {
  const key = `lock:${name}`, owner = `${instanceId}:${randomUUID()}`;
  if (!(await kv().lock(key, owner, ttlMs))) return undefined;
  const renew = setInterval(() => void kv().lock(key, owner, ttlMs).catch(() => undefined), ttlMs / 3);
  try { return await fn(); }
  finally { clearInterval(renew); await kv().unlock(key, owner).catch(() => undefined); }
}
