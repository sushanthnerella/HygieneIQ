'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Button, Load, cx, useAction } from '@/components/ui';
import { api, useApi, useNow } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { useRing } from '@/lib/ring';

interface Tk { id: string; number: number; status: string; createdAt: string; tableNumber: number | null; label: string; note: string; items: { id: string; name: string; variantName: string; addOns: string[]; qty: number; notes: string; void: boolean }[] }
const COLS = [['NEW', 'New'], ['PREPARING', 'Preparing'], ['READY', 'Ready']] as const;

export default function KdsPage() {
  const t = useT();
  const me = useMe();
  const q = useApi<{ tickets: Tk[]; slaMin: number }>('/kds', 'ticket order');
  const { run } = useAction();
  const now = useNow() + (me.outlet?.clockOffsetMs ?? 0);
  const { on, enable } = useRing(false);
  // One chime when a new ticket lands; the kitchen does not need continuous ringing.
  const known = useRef<number | null>(null);
  const top = Math.max(0, ...(q.data?.tickets.map((x) => Date.parse(x.createdAt)) ?? []));
  useEffect(() => { if (!q.data) return; if (known.current !== null && top > known.current && on) enable(); known.current = top; }, [top, q.data, on, enable]);
  const sla = (q.data?.slaMin ?? 15) * 60;
  return (
    <div className="min-h-dvh bg-[#0f211b] text-white">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h1 className="text-xl font-bold">{t('Kitchen')} <span className="font-normal text-white/60">{me.outlet?.name}</span></h1>
        <div className="flex gap-2">{!on && <Button tone="warn" size="sm" onClick={enable}>{t('Turn on sound')}</Button>}
          <Link href="/me" className="flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold hover:bg-white/10">{t('Checklists and my work')}</Link>
          <Button tone="plain" size="sm" onClick={async () => { await api('/auth/logout', 'POST'); location.href = '/login'; }}>{t('Sign out')}</Button></div>
      </header>
      <Load q={q}>{(d) => <main className="grid gap-4 p-4 pt-0 md:grid-cols-3">{COLS.map(([k, label]) => { const list = d.tickets.filter((x) => x.status === k); return (
        <section key={k} aria-label={t(label)}><h2 className="mb-3 border-b border-white/20 pb-2 text-lg font-semibold">{t(label)} <span className="num text-white/60">{list.length}</span></h2>
          <ul className="space-y-4">{list.map((x) => {
            const age = Math.max(0, Math.floor((now - Date.parse(x.createdAt)) / 1000));
            const state = k === 'READY' || age < sla * 0.75 ? 'ok' : age < sla ? 'warn' : 'late';
            return <li key={x.id} data-sla={state} className="ticket bg-white p-4 text-ink">
              <div className={cx('-mx-4 -mt-4 mb-3 flex items-center justify-between px-4 py-2', state === 'late' ? 'bg-chilli text-white' : state === 'warn' ? 'bg-turmeric' : 'bg-mint')}>
                <span className="text-xl font-bold">{x.tableNumber ? t('Table {n}', { n: x.tableNumber }) : x.label}</span>
                <span className="num text-right font-semibold">{Math.floor(age / 60)}:{String(age % 60).padStart(2, '0')}{state === 'late' && <span className="block text-sm">{t('Late')}</span>}</span></div>
              <p className="num mb-1 text-sm text-muted">KOT {x.number}</p>
              <ul className="space-y-1.5">{x.items.map((i) => <li key={i.id} className={cx('text-lg leading-snug', i.void && 'text-muted line-through')}><span className="num font-bold">{i.qty} ×</span> {i.name}{i.variantName && ` (${i.variantName})`}{i.addOns.length > 0 && <span className="block pl-7 text-base">+ {i.addOns.join(', ')}</span>}{i.notes && <span className="block pl-7 text-base font-semibold text-chilli">{i.notes}</span>}{i.void && <span className="ml-2 inline-block no-underline">{t('Cancelled')}</span>}</li>)}</ul>
              {x.note && <p className="mt-2 rounded bg-turmeric-soft p-2">{x.note}</p>}
              {k !== 'READY' ? <Button size="lg" className="mt-4 w-full" onClick={() => { const status = k === 'NEW' ? 'PREPARING' : 'READY'; q.guess((y) => ({ ...y, tickets: y.tickets.map((z) => (z.id === x.id ? { ...z, status } : z)) }), run(() => api(`/tickets/${x.id}/status`, 'POST', { status }))); }}>{k === 'NEW' ? t('Start preparing') : t('Mark ready')}</Button> : <p className="mt-3 text-muted">{t('Waiting for the waiter')}</p>}
            </li>; })}{!list.length && <li className="py-6 text-center text-white/50">{t('Nothing here')}</li>}</ul></section>); })}</main>}</Load>
    </div>
  );
}
