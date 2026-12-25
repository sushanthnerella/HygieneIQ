'use client';
import Link from 'next/link';
import { GettingStarted } from '@/components/onboarding';
import { STATES } from '@/components/order/table-map';
import { Badge, Card, Load, PageHead, Stat } from '@/components/ui';
import { useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise } from '@/lib/money';
import { formatDay } from '@/lib/time';

interface D {
  day: string; today: { salesPaise: number; bills: number; orders: number; covers: number; averageBillPaise: number }; tables: Record<string, number>; pendingOrders: number; kitchenLate: number; staffOnShift: number; waitersOnShift: number;
  ratings: { avg: number | null; n: number; top: { name: string; avg: number }[]; bottom: { name: string; avg: number }[]; complaints: { comment: string; overall: number }[] }; lowStock: string[]; expiring: { name: string; batchNo: string; daysLeft: number }[]; readiness: { score: number; reasons: string[] } | null; openTasks: number;
}
export default function Dashboard() {
  const me = useMe();
  const t = useT();
  const q = useApi<D>('/dashboard', 'bill order ticket table feedback inventory compliance staff clock');
  const link = 'inline-flex min-h-11 items-center font-semibold text-leaf underline';
  return <Load q={q}>{(d) => <><PageHead title={t('Today')} sub={formatDay(d.day)} />
    {['owner', 'manager'].includes(me.role!) && <GettingStarted />}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label={t('Sales')} value={formatPaise(d.today.salesPaise)} sub={t('{n} bills', { n: d.today.bills })} /><Stat label={t('Orders')} value={d.today.orders} sub={t('{n} guests', { n: d.today.covers })} /><Stat label={t('Average bill')} value={formatPaise(d.today.averageBillPaise)} /><Stat label={t('Staff checked in')} value={d.staffOnShift} sub={t('{n} waiters', { n: d.waitersOnShift })} />
      <Stat label={t('Orders to confirm')} value={d.pendingOrders} tone={d.pendingOrders ? 'amber' : undefined} /><Stat label={t('Late in the kitchen')} value={d.kitchenLate} tone={d.kitchenLate ? 'red' : undefined} /><Stat label={t('Rating, last 7 days')} value={d.ratings.avg ? `${d.ratings.avg.toFixed(1)} / 5` : '–'} sub={t('from {n} guests', { n: d.ratings.n })} /><Stat label={t('Open tasks')} value={d.openTasks} />
    </div>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
      <Card title={t('Tables now')} action={<Link className={link} href="/app/floor">{t('Open table map')}</Link>}><dl className="grid grid-cols-2 gap-3">{Object.entries(STATES).map(([k, s]) => <div key={k} className={`rounded-lg border-2 p-3 ${s.box}`}><dt className="text-sm">{t(s.label)}</dt><dd className="num text-2xl font-bold">{d.tables[k] ?? 0}</dd></div>)}</dl></Card>
      {d.readiness && <Card title={t('Food safety')} action={<Link className={link} href="/app/compliance">{t('Open')}</Link>}><p className="num text-3xl font-bold">{d.readiness.score}<span className="text-lg font-normal text-muted"> / 100</span></p><ul className="mt-2 list-disc space-y-1 pl-5">{d.readiness.reasons.map((r) => <li key={r}>{r}</li>)}</ul></Card>}
      <Card title={t('Stock')} action={<Link className={link} href="/app/inventory">{t('Open')}</Link>}>{!d.expiring.length && !d.lowStock.length && <p className="text-muted">{t('Nothing needs attention.')}</p>}{d.expiring.length > 0 && <><h3 className="font-medium">{t('Use first')}</h3><ul className="mb-3">{d.expiring.map((b, i) => <li key={i} className="flex justify-between py-1"><span>{b.name} {b.batchNo}</span><Badge tone={b.daysLeft < 0 ? 'red' : 'amber'}>{b.daysLeft < 0 ? t('Expired, do not use') : b.daysLeft === 0 ? t('Use today') : t('{n} days left', { n: b.daysLeft })}</Badge></li>)}</ul></>}{d.lowStock.length > 0 && <p><span className="font-medium">{t('Running low')}:</span> {d.lowStock.join(', ')}</p>}</Card>
      <Card title={t('What guests say')} action={<Link className={link} href="/app/feedback">{t('Open')}</Link>}>{d.ratings.top.length > 0 && <div className="grid grid-cols-2 gap-4">{([['Best rated', d.ratings.top], ['Lowest rated', d.ratings.bottom]] as const).map(([l, x]) => <div key={l}><h3 className="font-medium">{t(l)}</h3><ul>{x.map((i) => <li key={i.name} className="flex justify-between gap-2"><span>{i.name}</span><span className="num">{i.avg.toFixed(1)}</span></li>)}</ul></div>)}</div>}{d.ratings.complaints.length > 0 && <><h3 className="mt-3 font-medium">{t('Recent complaints')}</h3><ul className="space-y-1">{d.ratings.complaints.map((c, i) => <li key={i} className="text-muted">“{c.comment}”</li>)}</ul></>}{!d.ratings.n && <p className="text-muted">{t('No ratings this week.')}</p>}</Card>
    </div></>}</Load>;
}
