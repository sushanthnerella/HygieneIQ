'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Demo iframes are named hiq-waiter, hiq-kds ... so each keeps its own login cookie. */
export function profile(): string {
  return typeof window !== 'undefined' && window.name.startsWith('hiq-') ? window.name.slice(4) : 'main';
}
let tableSession: string | null = null;
export const setTableSession = (t: string | null) => { tableSession = t; };

export class HttpError extends Error { constructor(m: string, public status: number, public code: string) { super(m); } }

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, headers: { 'x-hiq': profile(), 'content-type': 'application/json', ...(tableSession ? { 'x-table-session': tableSession } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch { throw new HttpError('Cannot reach the restaurant system. Check your connection.', 0, 'network'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(data.error ?? `Request failed (${res.status})`, res.status, data.code ?? '');
  return data as T;
}
/** Links to PDFs, CSVs and images carry the login profile in the URL because they cannot send headers. */
export const fileUrl = (path: string) => `/api${path}${path.includes('?') ? '&' : '?'}p=${profile()}`;

type Listener = (type: string) => void;
const listeners = new Set<Listener>();
let es: EventSource | null = null;
let esUrl = '';
function connect() {
  const url = tableSession ? `/api/c/stream?ts=${tableSession}` : `/api/stream?p=${profile()}`;
  if (es && esUrl === url && es.readyState !== EventSource.CLOSED) return;
  es?.close();
  es = new EventSource(url);
  esUrl = url;
  let first = true;
  // After a dropped connection we may have missed events, so refresh everything on reconnect.
  es.addEventListener('ready', () => { if (!first) listeners.forEach((l) => l('*')); first = false; });
  es.onmessage = (m) => { const { type } = JSON.parse(m.data); listeners.forEach((l) => l(type)); };
}
export function useEvents(types: string, fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!types) return;
    connect();
    const want = types.split(' ');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const l: Listener = (t) => { if (t === '*' || want.includes(t)) { clearTimeout(timer); timer = setTimeout(() => ref.current(), 60); } };
    listeners.add(l);
    return () => { clearTimeout(timer); listeners.delete(l); };
  }, [types]);
}

/** Loads a GET endpoint and reloads it when any of the listed realtime events arrive. */
export function useApi<T>(path: string | null, events = '') {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: HttpError }>({ path: null });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    try { const data = await api<T>(path); if (n === seq.current) setState({ path, data }); }
    catch (e) { if (n === seq.current) setState((s) => ({ path, data: s.path === path ? s.data : undefined, error: e as HttpError })); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  useEvents(events, load);
  const fresh = state.path === path;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, loading: !!path && !(fresh && (state.data || state.error)), reload: load };
}
/** Ticks so timers on screen stay current. */
export function useNow(ms = 1000): number {
  const [now, set] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return now;
}
/** Shrinks phone photos before upload. */
export async function readImage(file: File, max = 1600): Promise<string> {
  const asUrl = () => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(file); });
  if (!file.type.startsWith('image/')) return asUrl();
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp || (Math.max(bmp.width, bmp.height) <= max && file.size < 1_500_000)) return asUrl();
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.85);
}
