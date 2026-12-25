'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Demo iframes are named hiq-waiter, hiq-kds ... so each keeps its own login cookie. */
export function profile(): string {
  return typeof window !== 'undefined' && window.name.startsWith('hiq-') ? window.name.slice(4) : 'main';
}
let tableSession: string | null = null;
export const setTableSession = (t: string | null) => { tableSession = t; };

export class HttpError extends Error { constructor(m: string, public status: number, public code: string) { super(m); } }

/** Long enough for a slow phone, short enough that nobody stares at a stuck button. Photos, cameras and AI get longer. */
const SLOW_JOBS = /camera|photo|label|scan|snapshot|ask|caption|describe|documents|portability|payroll|signup/;
const limitFor = (path: string) => (SLOW_JOBS.test(path) ? 75_000 : 20_000);
export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, headers: { 'x-hiq': profile(), 'content-type': 'application/json', ...(tableSession ? { 'x-table-session': tableSession } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}), signal: AbortSignal.timeout(limitFor(path)),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError') throw new HttpError('This is taking too long. Check your connection, then try again.', 0, 'timeout');
    throw new HttpError('Cannot reach the restaurant system. Check your connection.', 0, 'network');
  }
  const data = await res.json().catch((e) => { if (res.ok && e instanceof DOMException) throw new HttpError('This is taking too long. Check your connection, then try again.', 0, 'timeout'); return {}; });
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
  const seq = useRef(0), held = useRef(0);
  const load = useCallback(async () => {
    if (!path || held.current) return;
    const n = ++seq.current;
    try { const data = await api<T>(path); if (n === seq.current) setState({ path, data }); }
    catch (e) { if (n === seq.current) setState((s) => ({ path, data: s.path === path ? s.data : undefined, error: e as HttpError })); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  useEvents(events, load);
  const fresh = state.path === path;
  /**
   * Shows a change before the server answers, then loads the truth once `sent` has finished, whether it worked or not.
   * Until then other reloads wait, so an older answer cannot flash up over the guess.
   */
  const guess = useCallback((f: (d: T) => T, sent: Promise<unknown>) => {
    held.current++; seq.current++;
    setState((s) => (s.data ? { ...s, data: f(s.data) } : s));
    const done = () => { if (!--held.current) void load(); };
    sent.then(done, done);
  }, [load]);
  return { guess, data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, loading: !!path && !(fresh && (state.data || state.error)), reload: load };
}
async function fetchPages<T>(path: string, key: string, count: number) {
  const page = (after = '') => api<Record<string, unknown>>(`${path}${after ? `${path.includes('?') ? '&' : '?'}after=${after}` : ''}`);
  let r = await page();
  const rows = [...(r[key] as T[])];
  for (let i = 1; i < count && r.next; i++) { r = await page(r.next as string); rows.push(...(r[key] as T[])); }
  return { rows, next: r.next as string | null };
}
/** A list that grows a page at a time. New events reload what is on screen, so nothing already shown disappears. */
export function usePages<T extends { id: string }>(path: string, key: string, events = '') {
  const [state, setState] = useState<{ path: string; rows: T[]; next: string | null }>();
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const pages = useRef(1), seq = useRef(0);
  const load = useCallback((count: number) => {
    const n = ++seq.current;
    fetchPages<T>(path, key, count).then(
      (r) => { if (n === seq.current) { pages.current = count; setState({ path, ...r }); setError(undefined); setBusy(false); } },
      (e: Error) => { if (n === seq.current) { setError(e); setBusy(false); } },
    );
  }, [path, key]);
  useEffect(() => load(1), [load]);
  const reload = useCallback(() => load(pages.current), [load]);
  useEvents(events, reload);
  const data = state?.path === path ? state : undefined;
  return { data, error, reload, busy, more: () => { setBusy(true); load(pages.current + 1); } };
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
