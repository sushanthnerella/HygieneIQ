'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Checklists, Tasks } from '@/components/compliance';
import { StockIn, UseFirst, type Ing } from '@/components/stock';
import { Badge, Button, Card, Input, Load, Modal, PageHead, Select, Tabs, formData, useAction } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { MeProvider, homeFor, useMe } from '@/lib/me';
import { formatPaise } from '@/lib/money';
import { formatDay, minutesToClock } from '@/lib/time';

interface Mine { onShift: boolean; attendance: { dayKey: string; status: string }[]; balances: { id: string; name: string; paid: boolean; used: number; left: number; annual: number }[]; requests: { id: string; leaveType: { name: string }; fromDay: string; toDay: string; status: string }[]; roster: { dayKey: string; name: string; startMin: number; endMin: number }[]; payslips: { id: string; month: string; netPaise: number }[] }
const TONE = { pending: 'amber', approved: 'green', rejected: 'red' } as const;
function Work() {
  const t = useT();
  const q = useApi<Mine>('/me/staff', 'staff clock');
  const { busy, run } = useAction();
  const [ask, setAsk] = useState(false);
  return <Load q={q}>{(d) => <div className="space-y-4">
    <Card><div className="flex items-center justify-between gap-3"><p className="text-lg font-semibold">{d.onShift ? t('You are checked in') : t('You are not checked in')}</p><Button size="lg" tone={d.onShift ? 'plain' : 'primary'} busy={busy} onClick={async () => { await run(() => api(d.onShift ? '/attendance/check-out' : '/attendance/check-in', 'POST')); q.reload(); }}>{d.onShift ? t('Check out') : t('Check in')}</Button></div><p className="mt-1 text-muted">{t('{n} days present this month', { n: d.attendance.filter((a) => a.status !== 'absent').length })}</p></Card>
    <Card title={t('My shifts')}>{d.roster.length ? <ul className="space-y-1">{d.roster.map((r) => <li key={r.dayKey + r.name} className="flex justify-between"><span>{formatDay(r.dayKey)}</span><span>{r.name}, {minutesToClock(r.startMin)} – {minutesToClock(r.endMin)}</span></li>)}</ul> : <p className="text-muted">{t('No shifts planned yet.')}</p>}</Card>
    <Card title={t('My leave')} action={<Button size="sm" onClick={() => setAsk(true)}>{t('Ask for leave')}</Button>}><ul className="space-y-1">{d.balances.filter((b) => b.paid).map((b) => <li key={b.id} className="flex justify-between"><span>{t(b.name)}</span><span className="num">{t('{a} of {b} days left', { a: b.left, b: b.annual })}</span></li>)}</ul>{d.requests.length > 0 && <ul className="mt-3 divide-y divide-line border-t border-line">{d.requests.map((r) => <li key={r.id} className="flex items-center justify-between gap-2 py-2"><span>{formatDay(r.fromDay)} – {formatDay(r.toDay)}<span className="block text-sm text-muted">{t(r.leaveType.name)}</span></span><Badge tone={TONE[r.status as 'pending']}>{t(r.status)}</Badge></li>)}</ul>}</Card>
    <Card title={t('My payslips')}>{d.payslips.length ? <ul className="space-y-1">{d.payslips.map((p) => <li key={p.id}><a className="flex min-h-11 items-center justify-between font-medium text-leaf underline" target="_blank" href={fileUrl(`/payslips/${p.id}.pdf`)}><span>{p.month}</span><span className="num">{formatPaise(p.netPaise)}</span></a></li>)}</ul> : <p className="text-muted">{t('No payslips yet.')}</p>}</Card>
    {ask && <Modal title={t('Ask for leave')} onClose={() => setAsk(false)}><form className="space-y-4" onSubmit={async (e) => { if (await run(() => api('/leave', 'POST', formData(e)), t('Request sent to your manager'))) { setAsk(false); q.reload(); } }}><Select label={t('Type')} name="leaveTypeId">{d.balances.map((b) => <option key={b.id} value={b.id}>{t(b.name)}</option>)}</Select><div className="grid grid-cols-2 gap-3"><Input label={t('First day')} name="fromDay" type="date" required /><Input label={t('Last day')} name="toDay" type="date" required /></div><Input label={t('Reason')} name="reason" /><Button type="submit" busy={busy}>{t('Send request')}</Button></form></Modal>}
  </div>}</Load>;
}
function KitchenStock() {
  const t = useT();
  const q = useApi<{ ingredients: Ing[] }>('/inventory', 'inventory');
  const [open, setOpen] = useState(false);
  return <><Button className="mb-3 w-full" disabled={!q.data} onClick={() => setOpen(true)}>{t('Receive stock')}</Button><UseFirst />{open && q.data && <StockIn ings={q.data.ingredients} done={() => { setOpen(false); q.reload(); }} />}</>;
}
function Inner() {
  const t = useT();
  const me = useMe();
  const f = me.outlet!.features;
  const [tab, setTab] = useState<string>('work');
  const tabs = [...(me.staffId ? [{ key: 'work', label: t('My work') }] : []), ...(f.compliance ? [{ key: 'checks', label: t('Checklists') }, { key: 'tasks', label: t('Tasks') }] : []), ...(f.inventory && me.role !== 'waiter' && me.role !== 'cashier' ? [{ key: 'stock', label: t('Stock') }] : [])];
  return <main className="mx-auto max-w-3xl p-4"><Link href={homeFor(me.role)} className="flex min-h-11 items-center font-semibold text-leaf">← {t('Back')}</Link><PageHead title={me.user.name} /><Tabs tabs={tabs} value={tab} onChange={setTab} />{tab === 'work' && me.staffId && <Work />}{tab === 'checks' && <Checklists />}{tab === 'tasks' && <Tasks />}{tab === 'stock' && <KitchenStock />}</main>;
}
export default function MePage() { return <MeProvider><Inner /></MeProvider>; }
