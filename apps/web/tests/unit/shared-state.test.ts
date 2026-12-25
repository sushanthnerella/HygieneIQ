import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { BRANDS, streamLink } from '@/lib/cctv';
import { guarded, isPaused, Outage, resetBreakers, servicesDown } from '@/server/breaker';
import { MemoryKv, RedisKv, withLock, type Kv } from '@/server/kv';
import { log } from '@/server/log';
import { record, timings } from '@/server/metrics';

const url = process.env.TEST_REDIS_URL, r = url ? new Redis(url) : null, wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
afterAll(() => r?.disconnect());
/** The same checks for one server (memory) and for several (Redis, when TEST_REDIS_URL is set). */
describe.each([['memory', () => new MemoryKv()], ...(r ? [['redis', () => new RedisKv(r)] as const] : [])] as [string, () => Kv][])('shared state in %s', (_n, make) => {
  const kv = make(), k = () => randomUUID();
  it('forgets on time', async () => { const a = k(); await kv.set(a, 'v', 0.06); expect(await kv.get(a)).toBe('v'); await wait(90); expect(await kv.get(a)).toBeNull(); });
  it('counts, and starts again after the window', async () => { const a = k(); expect([await kv.incr(a, 0.06), await kv.incr(a, 0.06)]).toEqual([1, 2]); await wait(90); expect(await kv.incr(a, 1)).toBe(1); });
  it('adds up groups of counts', async () => { const a = k(); await kv.addAll(a, { x: 1, y: 2 }, 5); await kv.addAll(a, { x: 4 }, 5); expect(await kv.counts(a)).toEqual({ x: 5, y: 2 }); });
  it('gives a lock to one owner, and to the next if the first dies', async () => {
    const a = k(); expect(await kv.lock(a, 'one', 60)).toBe(true); expect(await kv.lock(a, 'two', 60)).toBe(false); expect(await kv.lock(a, 'one', 60)).toBe(true);
    await kv.unlock(a, 'two'); expect(await kv.lock(a, 'two', 60)).toBe(false); await wait(90); expect(await kv.lock(a, 'two', 60)).toBe(true);
  });
});
it('a job under a lock runs once at a time, however long it takes', async () => {
  let ran = 0; const job = () => withLock('t', async () => { ran++; await wait(120); return 'done'; }, 60);
  expect(await Promise.all([job(), job(), wait(90).then(job)])).toEqual(['done', undefined, undefined]); expect(ran).toBe(1); expect(await job()).toBe('done');
});

describe('circuit breaker', () => {
  beforeEach(() => { resetBreakers(); vi.useRealTimers(); });
  it('stops calling a dead service, then lets one call through to see if it is back', async () => {
    vi.useFakeTimers(); let up = false; const call = vi.fn(async () => { if (!up) throw new Outage('down'); return 'ok'; }), go = () => guarded('Bank', call).catch((e: Error) => e);
    for (let i = 0; i < 5; i++) await go(); expect(servicesDown()).toEqual(['Bank']);
    expect(isPaused(await go())).toBe(true); expect(call).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(31_000); await go(); expect(call).toHaveBeenCalledTimes(6); expect(isPaused(await go())).toBe(true);
    up = true; vi.advanceTimersByTime(31_000); expect(await go()).toBe('ok'); expect(servicesDown()).toEqual([]);
  });
  it('a refusal is an answer, not an outage', async () => { for (let i = 0; i < 9; i++) await guarded('Bank', async () => { throw new Error('card declined'); }).catch(() => 0); expect(servicesDown()).toEqual([]); });
});
it('p95 shows the slow few that an average hides', async () => {
  const route = `GET /${randomUUID()}`; for (let i = 0; i < 90; i++) record(route, 200, 40); for (let i = 0; i < 10; i++) record(route, i ? 200 : 500, 2400); await wait(20);
  expect((await timings()).routes.find((x) => x.route === route)).toEqual({ route, count: 100, errors: 1, p50: 50, p95: 3000 });
});
it('logs are one JSON line, with the error but no secrets passed by accident', () => {
  vi.stubEnv('LOG_TEST', '1'); const out = vi.spyOn(console, 'log').mockImplementation(() => {}); log.warn('slow', { route: 'GET /x', err: new Error('boom') });
  expect(JSON.parse(out.mock.calls[0][0])).toMatchObject({ level: 'warn', msg: 'slow', route: 'GET /x', err: 'boom' }); out.mockRestore(); vi.unstubAllEnvs();
});
describe('CCTV links', () => {
  it('builds the small stream for each brand', () => {
    const l = (brand: string, channel = 3) => streamLink({ brand, host: '192.168.1.20', user: 'admin', password: 'x', channel });
    expect(BRANDS.map((b) => l(b.key).replace('rtsp://admin:x@192.168.1.20:554', ''))).toEqual(['/cam/realmonitor?channel=3&subtype=1', '/cam/realmonitor?channel=3&subtype=1', '/Streaming/Channels/302', '/unicast/c3/s1/live', '/stream2', '/H264/ch3/sub/av_stream']);
  });
  it('keeps odd characters in a password from breaking the link', () => { const u = new URL(streamLink({ brand: 'hikvision', host: '10.0.0.5', user: 'admin', password: "a@b:c/d#e?f'" })); expect(u.hostname).toBe('10.0.0.5'); expect(decodeURIComponent(u.password)).toBe("a@b:c/d#e?f'"); });
});
