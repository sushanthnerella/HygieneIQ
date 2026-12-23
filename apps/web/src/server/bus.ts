import { EventEmitter } from 'node:events';

export interface BusEvent {
  type: 'order' | 'ticket' | 'table' | 'alert' | 'menu' | 'bill' | 'message' | 'session' | 'staff' | 'inventory' | 'compliance' | 'camera' | 'marketing' | 'feedback' | 'clock';
  sessionId?: string | null;
  data?: Record<string, unknown>;
}
const g = globalThis as unknown as { __hiqBus?: EventEmitter };
const bus = (g.__hiqBus ??= new EventEmitter().setMaxListeners(0));

export const publish = (outletId: string, e: BusEvent) => void bus.emit(outletId, e);
export function subscribe(outletId: string, fn: (e: BusEvent) => void): () => void {
  bus.on(outletId, fn);
  return () => void bus.off(outletId, fn);
}
