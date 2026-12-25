'use client';
import Link from 'next/link';
import { useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { cx } from './ui';

const STEP: Record<string, [title: string, why: string, href: string, guide: string]> = {
  details: ['Add your address and phone', 'They are printed on every bill.', '/app/settings', 'start'],
  menu: ['Add your menu', 'Guests see it as soon as they scan.', '/app/menu', 'menu'],
  tables: ['Add tables and print the QR codes', 'One code for each table.', '/app/setup', 'tables'],
  staff: ['Add your waiters and kitchen staff', 'Orders ring on their phones.', '/app/staff', 'staff'],
  upi: ['Add your UPI ID', 'Guests pay straight to your bank.', '/app/settings', 'payments'],
  order: ['Try one order from start to paid', 'Scan a table yourself, before a guest does.', '/app/setup', 'service'],
  papers: ['Add your FSSAI licence', 'We remind you before it expires.', '/app/compliance', 'food-safety'],
  cameras: ['Connect your CCTV', 'See which tables are free or need cleaning.', '/app/cameras', 'cctv'],
};
/** Disappears by itself when the needed steps are done. */
export function GettingStarted() {
  const t = useT();
  const q = useApi<{ steps: { key: string; done: boolean; optional: boolean }[]; left: number }>('/onboarding', 'menu table staff order bill compliance camera');
  if (!q.data?.left) return null;
  const { steps, left } = q.data, next = steps.find((s) => !s.done);
  return (
    <section aria-label={t('Getting started')} className="mb-6 rounded-xl border border-line bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl font-bold">{t('Get your restaurant ready')}</h2><p className="num text-muted">{t('{n} steps left', { n: left })}</p></div>
      <ol className="mt-3 divide-y divide-line">{steps.map((s) => { const [title, why, href, guide] = STEP[s.key]; return (
        <li key={s.key} className={cx('flex flex-wrap items-center gap-x-4 gap-y-1 py-3', s.done && 'text-muted')}>
          <span aria-hidden className={cx('grid size-7 shrink-0 place-items-center rounded-full border-2 font-bold', s.done ? 'border-leaf bg-leaf text-white' : 'border-line')}>{s.done ? '✓' : ''}</span>
          <span className="min-w-48 flex-1"><span className={cx('block font-semibold', s.done && 'font-normal')}>{t(title)}{s.optional && ` ${t('(when you are ready)')}`}</span>{!s.done && <span className="text-sm text-muted">{t(why)}</span>}</span>
          {s.done ? <span className="text-sm">{t('Done')}</span> : <><Link className="min-h-11 content-center font-medium text-leaf underline" href={`/guide#${guide}`}>{t('How')}</Link>
            <Link href={href} className={cx('inline-flex min-h-11 items-center rounded-lg px-4 font-semibold', s === next ? 'bg-leaf text-white hover:bg-leaf-dark' : 'border border-line hover:bg-mint')}>{t('Open')}</Link></>}
        </li>); })}</ol>
    </section>
  );
}
