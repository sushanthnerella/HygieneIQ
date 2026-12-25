import { ApiError } from './errors';
import { log } from './log';

/**
 * When an outside service keeps failing, stop calling it for a while. Without this, every guest who taps Pay would wait
 * for the same 15-second timeout. After the pause one call is let through to see whether it is back.
 */
const LIMIT = 5, PAUSE_MS = 30_000;
interface State { fails: number; openUntil: number; trying: boolean }
const g = globalThis as unknown as { __hiqBreakers?: Map<string, State> };
const states = (g.__hiqBreakers ??= new Map());

/** Mark an error as "the service is down", as opposed to "it answered and said no". */
export class Outage extends Error {}
const isOutage = (e: unknown) => e instanceof Outage || (e instanceof TypeError && /fetch failed/.test(e.message)) || (e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name));
export const isPaused = (e: unknown) => e instanceof ApiError && e.code === 'service_paused';

export async function guarded<T>(service: string, fn: () => Promise<T>): Promise<T> {
  const s = states.get(service) ?? { fails: 0, openUntil: 0, trying: false };
  states.set(service, s);
  const now = Date.now();
  if (s.fails >= LIMIT && (now < s.openUntil || s.trying)) throw new ApiError(503, `${service} is not answering. Try again in a minute.`, 'service_paused');
  const probe = s.fails >= LIMIT;
  if (probe) s.trying = true;
  try {
    const out = await fn();
    if (s.fails >= LIMIT) log.info('service is back', { service });
    s.fails = 0;
    return out;
  } catch (e) {
    if (isOutage(e)) {
      if (++s.fails >= LIMIT) { s.openUntil = Date.now() + PAUSE_MS; if (s.fails === LIMIT) log.warn('service paused after repeated failures', { service, err: e }); }
    } else s.fails = 0; // it answered
    throw e;
  } finally { if (probe) s.trying = false; }
}
export const servicesDown = () => [...states].filter(([, s]) => s.fails >= LIMIT).map(([k]) => k);
export const resetBreakers = () => states.clear();
