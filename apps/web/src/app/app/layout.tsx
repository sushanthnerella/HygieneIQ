'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { cx, useAction } from '@/components/ui';
import { api } from '@/lib/client';
import { LANGS, useI18n, type Lang } from '@/lib/i18n';
import { MeProvider, useMe } from '@/lib/me';
import { NAV } from './nav';

function Shell({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const { t, lang, setLang } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const { run } = useAction();
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(me.role!) && (!i.feature || me.outlet!.features[i.feature])) })).filter((g) => g.items.length);
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_1fr]">
      <header className="no-print sticky top-0 z-20 flex items-center justify-between bg-bottle px-4 py-2 text-white lg:hidden">
        <span className="font-bold">{me.outlet?.name}</span>
        <button type="button" className="min-h-11 rounded-lg px-3 font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Close') : t('Menu bar')}</button>
      </header>
      <nav aria-label={t('Main')} className={cx('no-print bg-bottle px-3 pb-6 text-white lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto lg:pt-5', !open && 'hidden')}>
        <div className="mb-4 hidden px-3 lg:block"><p className="text-lg leading-tight font-bold">{me.outlet?.name}</p><p className="text-sm text-white/65">{me.user.name}, {t(me.role!)}</p></div>
        {groups.map((g) => (
          <div key={g.group} className="mb-3">
            <p className="px-3 py-1 text-sm text-white/55">{t(g.group)}</p>
            {g.items.map((i) => {
              const on = i.href === '/app' ? path === '/app' : path.startsWith(i.href);
              return <Link key={i.href} href={i.href} aria-current={on ? 'page' : undefined} onClick={() => setOpen(false)}
                className={cx('flex min-h-10 items-center rounded-lg px-3 font-medium', on ? 'bg-white text-bottle' : 'hover:bg-bottle-2')}>{t(i.label)}</Link>;
            })}
          </div>
        ))}
        <div className="mt-4 space-y-2 border-t border-white/15 px-3 pt-4 text-sm">
          {me.outlets.length > 1 && (
            <select aria-label={t('Restaurant')} className="min-h-10 w-full rounded-lg bg-bottle-2 px-2" value={me.outlet?.id} onChange={async (e) => { await api('/me/outlet', 'POST', { outletId: e.target.value }); location.href = '/app'; }}>
              {me.outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select aria-label={t('Language')} className="min-h-10 w-full rounded-lg bg-bottle-2 px-2" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
          {me.role === 'owner' && me.mode === 'cloud' && !me.outlet?.isDemo && <button type="button" className="min-h-10 font-medium text-white/80 hover:text-white" onClick={async () => { const name = prompt(t('Name of the new restaurant'))?.trim(); if (name && await run(() => api('/me/outlets', 'POST', { name }))) location.href = '/app/setup'; }}>{t('Add another restaurant')}</button>}
          <Link href="/guide" className="flex min-h-10 items-center font-medium text-white/80 hover:text-white">{t('Help and guide')}</Link>
          {me.demo && <Link href="/demo" className="flex min-h-10 items-center font-medium text-turmeric">{t('Demo control panel')}</Link>}
          <button type="button" className="min-h-10 font-medium text-white/80 hover:text-white" onClick={async () => { await api('/auth/logout', 'POST'); location.href = '/login'; }}>{t('Sign out')}</button>
        </div>
      </nav>
      <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <MeProvider allow={['owner', 'manager', 'cashier', 'consultant']}><Shell>{children}</Shell></MeProvider>;
}
