'use client';
import { useCallback, useEffect, useState } from 'react';
import { Outbox } from '@/components/outbox';
import { STATES } from '@/components/order/table-map';
import { Badge, Button, ErrorNote, Loading, cx, useAction } from '@/components/ui';
import { api, HttpError, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { MeProvider } from '@/lib/me';

interface Info { tables: { id: string; number: number; state: string; path: string; onCamera: boolean }[]; clock: string; day: string; offsetMin: number; vision: boolean }
/** Each frame has its own login cookie, picked by the frame's name (see lib/client.ts). */
const enter = async (profile: string, as: string) => {
  const r = await fetch('/api/demo/enter', { method: 'POST', headers: { 'x-hiq': profile, 'content-type': 'application/json' }, body: JSON.stringify({ as }) });
  if (!r.ok) throw new HttpError((await r.json()).error, r.status, '');
};
const VIEWS = [['customer', 'Customer'], ['waiter', 'Waiter'], ['kitchen', 'Kitchen'], ['manager', 'Manager'], ['outbox', 'Messages']] as const;

function Frame({ name, src, title, wide }: { name: string; src: string; title: string; wide?: boolean }) {
  // Desktop screens are drawn at full width and scaled down, so they look as they do on a real monitor.
  return <div className={cx('overflow-hidden rounded-xl border border-white/20 bg-page', wide ? 'h-[34rem]' : 'h-[44rem]')}><iframe key={src} name={`hiq-${name}`} src={src} title={title} className={cx('border-0', wide ? 'h-[200%] w-[200%] origin-top-left scale-50' : 'size-full')} /></div>;
}
function Panel() {
  const t = useT();
  const q = useApi<Info>('/demo/info', 'table clock camera');
  const { busy, run } = useAction();
  const [table, setTable] = useState(4);
  const [view, setView] = useState<string>('customer');
  const act = useCallback(async (path: string, body: object, ok: string) => { await run(() => api(path, 'POST', body), ok); q.reload(); }, [run, q]);
  if (!q.data) return q.error ? <div className="p-6"><ErrorNote error={q.error} retry={q.reload} /></div> : <Loading />;
  const d = q.data, cur = d.tables.find((x) => x.number === table) ?? d.tables[0];
  const scene = (state: string, ok: string) => act('/demo/scene', { camera: 'dining', table, state }, ok);
  const group = 'flex flex-wrap items-center gap-2 rounded-xl bg-bottle-2 p-3';
  const pane = (k: string) => cx(view !== k && 'max-xl:hidden');
  return (
    <main className="min-h-dvh bg-bottle p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Demo Bistro</h1><p className="num">{d.day}, {d.clock}{d.offsetMin > 0 && ` (+${d.offsetMin >= 1440 ? `${Math.floor(d.offsetMin / 1440)} d ` : ''}${Math.floor((d.offsetMin % 1440) / 60)} h ${d.offsetMin % 60} min)`}</p></div>
      <div className="my-4 grid gap-3 lg:grid-cols-3">
        <section className={group} aria-label={t('Table')}><label className="font-semibold" htmlFor="tbl">{t('Table')}</label><select id="tbl" className="min-h-11 rounded-lg bg-white px-3 text-ink" value={table} onChange={(e) => setTable(+e.target.value)}>{d.tables.map((x) => <option key={x.id} value={x.number}>{x.number}</option>)}</select><Badge tone="grey">{t(STATES[cur.state].label)}</Badge>
          <Button tone="warn" busy={busy} onClick={() => act('/demo/order', { table }, t('Order placed at table {n}', { n: table }))}>{t('Simulate customer order')}</Button></section>
        <section className={group} aria-label={t('Cameras')}>{d.vision ? <>
          <Button size="sm" tone="plain" disabled={!cur.onCamera} busy={busy} onClick={() => scene('people', t('Guests are sitting down'))}>{t('Guests sit down')}</Button><Button size="sm" tone="plain" disabled={!cur.onCamera} busy={busy} onClick={() => scene('dirty', t('Guests left, dishes remain'))}>{t('Simulate table vacated')}</Button><Button size="sm" tone="plain" disabled={!cur.onCamera} busy={busy} onClick={() => scene('clean', t('Table cleared'))}>{t('Table is cleared')}</Button>
          <Button size="sm" tone="plain" busy={busy} onClick={() => act('/demo/scene', { camera: 'kitchen', state: 'no_cap' }, t('A cook has no cap. An event appears in a few seconds.'))}>{t('Cook without cap')}</Button><Button size="sm" tone="plain" busy={busy} onClick={() => act('/demo/scene', { camera: 'store', state: 'rat' }, t('Something moves in the store at night'))}>{t('Rat at night')}</Button><Button size="sm" tone="plain" busy={busy} onClick={async () => { await act('/demo/scene', { camera: 'kitchen', state: 'ok' }, ''); await act('/demo/scene', { camera: 'store', state: 'empty' }, t('Kitchen and store are back to normal')); }}>{t('Back to normal')}</Button>
          {!cur.onCamera && <p className="w-full text-sm text-white/70">{t('The dining camera sees tables 1 to 6.')}</p>}</> : <p className="text-white/80">{t('The camera service is not running, so camera controls are off. Everything else works.')}</p>}</section>
        <section className={group} aria-label={t('Time')}><span className="font-semibold">{t('Fast-forward')}</span>{([[1, '1 min'], [15, '15 min'], [60, '1 h'], [1440, '1 day']] as const).map(([m, l]) => <Button key={m} size="sm" tone="plain" busy={busy} onClick={() => act('/demo/clock', { minutes: m }, t('Moved ahead {x}', { x: l }))}>+{l}</Button>)}{d.offsetMin > 0 && <Button size="sm" tone="plain" busy={busy} onClick={() => act('/demo/clock', { reset: true }, t('Clock is back to now'))}>{t('Reset clock')}</Button>}</section>
      </div>
      <div role="tablist" className="mb-3 flex gap-1 overflow-x-auto xl:hidden">{VIEWS.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} className={cx('min-h-11 rounded-lg px-4 font-semibold', view === k ? 'bg-white text-bottle' : 'text-white')}>{t(l)}</button>)}</div>
      <div className="grid items-start gap-4 xl:grid-cols-[23rem_23rem_1fr]">
        <section className={pane('customer')} aria-label={t('Customer')}><h2 className="mb-1 font-semibold max-xl:hidden">{t('Customer, table {n}', { n: table })}</h2><Frame name="customer" src={cur.path} title={t('Customer')} /></section>
        <section className={pane('waiter')} aria-label={t('Waiter')}><h2 className="mb-1 font-semibold max-xl:hidden">{t('Waiter')} (Ravi)</h2><Frame name="waiter" src="/waiter" title={t('Waiter')} /></section>
        <div className="grid min-w-0 gap-4">
          <section className={cx('min-w-0', pane('kitchen'))} aria-label={t('Kitchen')}><h2 className="mb-1 font-semibold max-xl:hidden">{t('Kitchen')}</h2><Frame wide name="kitchen" src="/kds" title={t('Kitchen')} /></section>
          <section className={cx('min-w-0', pane('manager'))} aria-label={t('Manager')}><h2 className="mb-1 flex justify-between font-semibold max-xl:hidden"><span>{t('Manager')}</span><a className="underline" href="/app" target="_blank">{t('Open full size')}</a></h2><Frame wide name="manager" src="/app/floor" title={t('Manager')} /></section>
        </div>
        <section className={cx('text-ink xl:col-span-3', pane('outbox'))} aria-label={t('Messages')}><h2 className="mb-2 font-semibold text-white">{t('Every WhatsApp, SMS and phone call that would be sent')}</h2><Outbox compact /></section>
      </div>
    </main>
  );
}
export default function DemoPage() {
  const [state, setState] = useState<'wait' | 'ok' | Error>('wait');
  useEffect(() => {
    let off = false;
    Promise.all([enter('main', 'manager'), enter('manager', 'owner'), enter('waiter', 'waiter'), enter('kitchen', 'kitchen')]).then(() => { if (!off) setState('ok'); }, (e: Error) => { if (!off) setState(e); });
    return () => { off = true; };
  }, []);
  if (state instanceof Error) return <main className="mx-auto max-w-lg p-6"><ErrorNote error={state} /></main>;
  return state === 'ok' ? <MeProvider allow={['manager']}><Panel /></MeProvider> : <Loading />;
}
