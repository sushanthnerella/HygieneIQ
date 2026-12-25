import { kv } from './kv';
import { log } from './log';

/** How long each API route takes, counted in 5-minute slots for the last hour. Averages hide the unlucky guests; the 95th percentile shows them. */
const EDGES = [25, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10_000, 30_000];
const SLOT_MS = 300_000, SLOTS = 12;
export const SLOW_MS = 1000;
const slotKey = (at: number) => `latency:${Math.floor(at / SLOT_MS)}`;

export function record(route: string, status: number, ms: number) {
  const i = EDGES.findIndex((e) => ms <= e);
  void kv().addAll(slotKey(Date.now()), { [`${route}|b${i < 0 ? EDGES.length : i}`]: 1, ...(status >= 500 ? { [`${route}|e`]: 1 } : {}) }, 7200).catch((err) => log.warn('could not record timing', { err }));
}
export interface RouteTiming { route: string; count: number; errors: number; p50: number; p95: number }
/** The upper edge of the slot that holds the given share of requests, so the figure is never better than the truth. */
function at(b: number[], share: number): number {
  const n = b.reduce((s, x) => s + x, 0);
  let seen = 0;
  for (const [i, x] of b.entries()) { seen += x; if (seen >= n * share) return EDGES[i] ?? 60_000; }
  return 0;
}
export async function timings(now = Date.now()): Promise<{ all: RouteTiming; routes: RouteTiming[] }> {
  const by = new Map<string, { b: number[]; e: number }>();
  for (const slot of await Promise.all(Array.from({ length: SLOTS }, (_, i) => kv().counts(slotKey(now - i * SLOT_MS))))) {
    for (const [f, n] of Object.entries(slot)) {
      const cut = f.lastIndexOf('|'), route = f.slice(0, cut), kind = f.slice(cut + 1);
      for (const k of [route, 'All requests']) {
        const r = by.get(k) ?? { b: Array<number>(EDGES.length + 1).fill(0), e: 0 };
        by.set(k, r);
        if (kind === 'e') r.e += n; else r.b[Number(kind.slice(1))] += n;
      }
    }
  }
  const out = (route: string, r = by.get(route) ?? { b: [0], e: 0 }): RouteTiming => ({ route, count: r.b.reduce((s, x) => s + x, 0), errors: r.e, p50: at(r.b, 0.5), p95: at(r.b, 0.95) });
  return { all: out('All requests'), routes: [...by.keys()].filter((k) => k !== 'All requests').map((k) => out(k)).sort((a, b) => b.p95 - a.p95 || b.count - a.count) };
}
