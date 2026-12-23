'use client';
import Link from 'next/link';
import { useState } from 'react';
import { SessionPanel } from '@/components/order/session-panel';
import { STATES, TableMap, since, type TableV } from '@/components/order/table-map';
import { Badge, Button, Load, Modal, cx, useAction } from '@/components/ui';
import { api, useApi, useNow } from '@/lib/client';
import { LANGS, useI18n, type Lang } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { useRing } from '@/lib/ring';

interface Alert { id: string; kind: string; title: string; status: string; level: number; dueAt: string | null; createdAt: string; sessionId: string | null; tableId: string | null; ringing: boolean }
interface State { now: string; onShift: boolean; staffId: string | null; alerts: Alert[]; tables: TableV[]; takeaway: { id: string; label: string }[] }

function AlertCard({ a, now, open, act }: { a: Alert; now: number; open(): void; act(): void }) {
  const { t } = useI18n();
  const left = a.dueAt ? Math.max(0, Math.ceil((Date.parse(a.dueAt) - now) / 1000)) : null;
  const waiting = a.status === 'open';
  return (
    <li className={cx('rounded-xl border-2 p-4', waiting ? 'border-chilli bg-chilli-soft' : 'border-line bg-white')}>
      <div className="flex items-start gap-3">
        <svg viewBox="0 0 24 24" className={cx('size-7 shrink-0 fill-chilli', waiting && a.ringing && 'ring')} aria-hidden><path d="M12 2a6 6 0 0 0-6 6v4.5L4 16v1h16v-1l-2-3.5V8a6 6 0 0 0-6-6zm0 20a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22z" /></svg>
        <div className="flex-1"><p className="text-xl leading-tight font-bold">{a.title}</p><p className="text-sm text-muted">{since(now - Date.parse(a.createdAt), t)}{a.level > 0 && `, ${t('nobody answered earlier')}`}{left !== null && waiting && `, ${t('{s} s left to accept', { s: left })}`}</p></div>
      </div>
      <div className="mt-3 flex gap-2">
        {waiting && <Button size="lg" className="flex-1" onClick={act}>{a.kind === 'new_order' ? t('Accept, I am going') : t('On it')}</Button>}
        {a.sessionId && <Button size="lg" tone={waiting ? 'plain' : 'primary'} className="flex-1" onClick={open}>{a.kind === 'new_order' && !waiting ? t('Check and confirm') : t('Open table')}</Button>}
      </div>
    </li>
  );
}
export default function WaiterPage() {
  const { t, lang, setLang } = useI18n();
  const me = useMe();
  const q = useApi<State>('/waiter/state', 'alert order ticket table bill session staff');
  const { busy, run } = useAction();
  const now = useNow() + (me.outlet?.clockOffsetMs ?? 0);
  const [sid, setSid] = useState<string | null>(null);
  const [table, setTable] = useState<TableV | null>(null);
  const open = q.data?.alerts.filter((a) => a.status === 'open') ?? [];
  const sound = useRing(open.some((a) => a.ringing));
  const act = async (path: string, ok?: string) => { await run(() => api(path, 'POST'), ok); q.reload(); };
  return (
    <div className="mx-auto min-h-dvh max-w-3xl">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-bottle px-4 py-3 text-white">
        <div><p className="font-bold">{me.user.name}</p><p className="text-sm text-white/70">{me.outlet?.name}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/me" className="flex min-h-11 items-center rounded-lg px-3 font-semibold hover:bg-bottle-2">{t('My work')}</Link>
          <select aria-label={t('Language')} className="min-h-11 rounded-lg bg-bottle-2 px-2 text-sm" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
          {q.data?.staffId && <Button tone={q.data.onShift ? 'plain' : 'warn'} busy={busy} onClick={() => act(q.data!.onShift ? '/attendance/check-out' : '/attendance/check-in', q.data!.onShift ? t('Checked out') : t('Checked in. Orders will now reach you.'))}>{q.data.onShift ? t('Check out') : t('Check in')}</Button>}
        </div>
      </header>
      <main className="space-y-6 p-4">
        {!sound.on && <Button tone="warn" className="w-full" onClick={() => { sound.enable(); if ('Notification' in window) void Notification.requestPermission(); }}>{t('Turn on sound for alerts')}</Button>}
        <Load q={q}>{(d) => <>
          {!d.onShift && d.staffId && <p className="rounded-lg bg-turmeric-soft p-3 text-turmeric-ink">{t('You are not checked in, so new orders go to someone else.')}</p>}
          <section aria-label={t('Alerts')}>{d.alerts.length ? <ul className="space-y-3">{d.alerts.map((a) => <AlertCard key={a.id} a={a} now={now} open={() => setSid(a.sessionId)} act={() => act(`/alerts/${a.id}/ack`)} />)}</ul> : <p className="rounded-xl border border-dashed border-line p-5 text-center text-muted">{t('No alerts. New orders ring here.')}</p>}</section>
          <TableMap tables={[...d.tables].sort((a, b) => +b.mine - +a.mine || a.number - b.number)} offset={me.outlet!.clockOffsetMs} onPick={(x) => (x.session ? setSid(x.session.id) : setTable(x))} />
        </>}</Load>
      </main>
      {sid && <SessionPanel id={sid} onClose={() => { setSid(null); q.reload(); }} />}
      {table && <Modal title={t('Table {n}', { n: table.number })} onClose={() => setTable(null)}><p className="mb-4"><Badge>{t(STATES[table.state].label)}</Badge></p>
        <Button size="lg" className="w-full" busy={busy} onClick={async () => { const r = await run(() => api<{ sessionId: string }>('/sessions', 'POST', { tableId: table.id, covers: table.seats })); if (r) { setTable(null); setSid(r.sessionId); q.reload(); } }}>{t('Seat guests and take an order')}</Button></Modal>}
    </div>
  );
}
