import { EventEmitter } from 'node:events';
import { connectRedis, instanceId, kv, redis } from './kv';
import { log } from './log';

export interface BusEvent {
  type: 'order' | 'ticket' | 'table' | 'alert' | 'menu' | 'bill' | 'message' | 'session' | 'staff' | 'inventory' | 'compliance' | 'camera' | 'marketing' | 'feedback' | 'clock';
  sessionId?: string | null;
  data?: Record<string, unknown>;
}
const g = globalThis as unknown as { __hiqBus?: EventEmitter; __hiqBusRemote?: boolean };
const bus = (g.__hiqBus ??= new EventEmitter().setMaxListeners(0));
const CHANNEL = 'hiq:events';

/** With several servers, a screen may be connected to a different one from where the change was made. */
function listenToOthers() {
  if (g.__hiqBusRemote || !process.env.REDIS_URL) return;
  g.__hiqBusRemote = true;
  const sub = connectRedis(process.env.REDIS_URL, 'events');
  void sub.subscribe(CHANNEL).catch((err) => log.error('could not subscribe to events', { err }));
  sub.on('message', (_c, raw) => { const { from, outletId, e } = JSON.parse(raw) as { from: string; outletId: string; e: BusEvent }; if (from !== instanceId) bus.emit(outletId, e); });
}
export const menuVersionKey = (outletId: string) => `menu-version:${outletId}`;

export function publish(outletId: string, e: BusEvent) {
  void (async () => {
    // Make the cached menu old before telling anyone to fetch it again.
    if (e.type === 'menu') await kv().incr(menuVersionKey(outletId), 86_400).catch(() => undefined);
    bus.emit(outletId, e);
    await redis()?.publish(CHANNEL, JSON.stringify({ from: instanceId, outletId, e }));
  })().catch((err) => log.warn('event did not reach the other servers', { err }));
}
export function subscribe(outletId: string, fn: (e: BusEvent) => void): () => void {
  listenToOthers();
  bus.on(outletId, fn);
  return () => void bus.off(outletId, fn);
}
