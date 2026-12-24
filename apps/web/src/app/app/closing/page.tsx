'use client';
import { useState } from 'react';
import { Button, Card, Input, Load, PageHead, Stat, Table, btn, formData, useAction } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useMe } from '@/lib/me';
import { useT } from '@/lib/i18n';
import { formatPaise, rupees } from '@/lib/money';
import { formatDay } from '@/lib/time';

interface Closing { dayKey: string; openingCashPaise: number; countedCashPaise: number; expectedCashPaise: number; differencePaise: number }
interface D { dayKey: string; openBills: number; stale: boolean; closing: Closing | null; history: Closing[]; summary: { bills: number; grossPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; discountPaise: number; refunds: number; refundPaise: number; netPaise: number; byMethod: Record<string, number>; cashRefundPaise: number } }
export default function ClosingPage() {
  const t = useT();
  const me = useMe();
  const [day, setDay] = useState('');
  const q = useApi<D>(`/closing${day ? `?day=${day}` : ''}`, 'bill');
  const { busy, run } = useAction();
  const [r, setR] = useState<{ from: string; to: string } | null>(null);
  const [cash, setCash] = useState({ open: '', counted: '' });
  return (
    <><PageHead title={t('Daily closing')} sub={t('Count the drawer, compare it with the bills, and save the day.')}><Input label={t('Day')} type="date" value={day || q.data?.dayKey || ''} onChange={(e) => setDay(e.target.value)} /></PageHead>
      <Load q={q}>{(d) => { const s = d.summary; const expected = rupees(cash.open || 0) + s.byMethod.cash - s.cashRefundPaise; const range = r ?? { from: d.dayKey, to: d.dayKey }; return <div className="space-y-5">
        {d.openBills > 0 && <p className="rounded-lg bg-turmeric-soft p-3 text-turmeric-ink">{t('{n} tables still have open bills.', { n: d.openBills })}</p>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label={t('Net sales')} value={formatPaise(s.netPaise)} sub={t('{n} bills', { n: s.bills })} /><Stat label={t('Cash')} value={formatPaise(s.byMethod.cash)} /><Stat label="UPI" value={formatPaise(s.byMethod.upi)} /><Stat label={t('Card')} value={formatPaise(s.byMethod.card)} />
          <Stat label={t('Taxable value')} value={formatPaise(s.taxablePaise)} /><Stat label="CGST + SGST" value={formatPaise(s.cgstPaise + s.sgstPaise)} /><Stat label={t('Discounts')} value={formatPaise(s.discountPaise)} /><Stat label={t('Refunds')} value={formatPaise(s.refundPaise)} sub={t('{n} bills', { n: s.refunds })} /></div>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Card title={t('Cash drawer')}>{d.closing ? <dl className="space-y-1">{([[t('Opening cash'), d.closing.openingCashPaise], [t('Should be in the drawer'), d.closing.expectedCashPaise], [t('Counted'), d.closing.countedCashPaise], [t('Difference'), d.closing.differencePaise]] as const).map(([l, v]) => <div key={l} className="flex justify-between"><dt>{l}</dt><dd className="num font-semibold">{formatPaise(v)}</dd></div>)}<p className="pt-2 font-semibold text-leaf-dark">{t('This day is closed.')}</p>
            {d.stale && <p role="alert" className="rounded-lg bg-turmeric-soft p-3 text-turmeric-ink">{t('Money was taken or refunded after this day was closed, so these figures no longer match.')}</p>}
            {me.role === 'owner' ? <Button tone="plain" busy={busy} onClick={async () => { const reason = prompt(t('Why are you reopening this day? It is saved in the audit log.')); if (reason && await run(() => api('/closing/reopen', 'POST', { day: d.dayKey, reason }), t('Day reopened. Count the drawer and close it again.'))) q.reload(); }}>{t('Reopen this day')}</Button> : d.stale && <p className="text-sm text-muted">{t('Ask the owner to reopen it.')}</p>}</dl>
            : <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('/closing', 'POST', { day: d.dayKey, openingCashPaise: rupees(cash.open || 0), countedCashPaise: rupees(cash.counted) }), t('Day closed'))) q.reload(); }}>
              <Input label={t('Opening cash (₹)')} type="number" min={0} step="0.01" value={cash.open} onChange={(e) => setCash({ ...cash, open: e.target.value })} /><Input label={t('Cash counted now (₹)')} type="number" min={0} step="0.01" required value={cash.counted} onChange={(e) => setCash({ ...cash, counted: e.target.value })} />
              <p className="flex justify-between"><span>{t('Should be in the drawer')}</span><strong className="num">{formatPaise(expected)}</strong></p>{cash.counted && <p className="flex justify-between"><span>{t('Difference')}</span><strong className={`num ${rupees(cash.counted) !== expected ? 'text-chilli' : ''}`}>{formatPaise(rupees(cash.counted) - expected)}</strong></p>}
              <Button type="submit" busy={busy}>{t('Close the day')}</Button></form>}</Card>
          <Card title={t('GST summary for your accountant')}><form className="space-y-4" onChange={(e) => setR(Object.fromEntries(new FormData(e.currentTarget)) as { from: string; to: string })} onSubmit={formData}><div className="grid grid-cols-2 gap-3"><Input label={t('From')} name="from" type="date" defaultValue={range.from} /><Input label={t('To')} name="to" type="date" defaultValue={range.to} /></div></form>
            <div className="mt-4 flex gap-2"><a className={btn('plain')} href={fileUrl(`/reports/gst.csv?from=${range.from}&to=${range.to}`)}>{t('Download CSV')}</a><a className={btn('plain')} target="_blank" href={fileUrl(`/reports/gst.pdf?from=${range.from}&to=${range.to}`)}>{t('Open PDF')}</a></div><p className="mt-3 text-sm text-muted">{t('A summary only. HygieneIQ does not file GST returns.')}</p></Card>
        </div>
        {d.history.length > 0 && <Card title={t('Earlier days')}><Table right={[1, 2, 3]} head={[t('Day'), t('Expected cash'), t('Counted'), t('Difference')]}>{d.history.map((h) => <tr key={h.dayKey}><td>{formatDay(h.dayKey)}</td><td className="text-right">{formatPaise(h.expectedCashPaise)}</td><td className="text-right">{formatPaise(h.countedCashPaise)}</td><td className={`text-right ${h.differencePaise ? 'text-chilli' : ''}`}>{formatPaise(h.differencePaise)}</td></tr>)}</Table></Card>}
      </div>; }}</Load></>
  );
}
