'use client';
import { useState } from 'react';
import { BillPanel } from '@/components/order/bill';
import { Badge, Button, Card, Empty, Input, Load, Modal, PageHead, Select, Table, formData, useAction, type Tone } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise } from '@/lib/money';

interface Row { id: string; sessionId: string; invoiceNo: string; status: string; totalPaise: number; discountPaise: number; issuedAt: string; session: { label: string; table: { number: number } | null }; payments: { method: string; status: string }[] }
const ST: Record<string, [string, Tone]> = { PAID: ['Paid', 'green'], ISSUED: ['To pay', 'amber'], CANCELLED: ['Cancelled', 'grey'], REFUNDED: ['Refunded', 'red'] };
export default function BillsPage() {
  const t = useT();
  const me = useMe();
  const [day, setDay] = useState('');
  const q = useApi<{ day: string; bills: Row[] }>(`/bills${day ? `?day=${day}` : ''}`, 'bill');
  const { busy, run } = useAction();
  const [open, setOpen] = useState<Row | null>(null);
  const [refund, setRefund] = useState<Row | null>(null);
  const boss = me.role === 'owner' || me.role === 'manager';
  return (
    <><PageHead title={t('Bills')}><Input label={t('Day')} type="date" value={day || q.data?.day || ''} onChange={(e) => setDay(e.target.value)} /></PageHead>
      <Load q={q}>{(d) => d.bills.length ? <Card><Table right={[4]} head={[t('Invoice'), t('Table'), t('Status'), t('Paid by'), t('Total'), '']}>{d.bills.map((b) => <tr key={b.id}>
        <td className="font-medium">{b.invoiceNo}</td><td>{b.session.table?.number ?? b.session.label}</td><td><Badge tone={ST[b.status][1]}>{t(ST[b.status][0])}</Badge></td><td>{[...new Set(b.payments.filter((p) => p.status === 'SUCCESS').map((p) => t(p.method)))].join(', ') || '–'}</td><td className="text-right font-semibold">{formatPaise(b.totalPaise)}</td>
        <td className="text-right whitespace-nowrap"><Button size="sm" tone="plain" aria-label={`${t('Open')}: ${b.invoiceNo}`} onClick={() => setOpen(b)}>{t('Open')}</Button> {boss && b.status === 'PAID' && <Button size="sm" tone="ghost" aria-label={`${t('Refund')}: ${b.invoiceNo}`} onClick={() => setRefund(b)}>{t('Refund')}</Button>}</td></tr>)}</Table></Card> : <Empty>{t('No bills on this day.')}</Empty>}</Load>
      {open && <Modal title={open.invoiceNo} onClose={() => setOpen(null)}><BillPanel sessionId={open.sessionId} billId={open.id} closed hasOrders before={0} reload={q.reload} /></Modal>}
      {refund && <Modal title={t('Refund {x}', { x: `${refund.invoiceNo}, ${formatPaise(refund.totalPaise)}` })} onClose={() => setRefund(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api(`/bills/${refund.id}/refund`, 'POST', f), t('Refund recorded'))) { setRefund(null); q.reload(); } }}>
        <Input label={t('Reason')} name="reason" required autoFocus /><Select label={t('Refunded by')} name="method"><option value="cash">{t('cash')}</option><option value="upi">UPI</option><option value="card">{t('card')}</option></Select><p className="text-sm text-muted">{t('This records the refund. Return UPI or card money from your payment provider.')}</p><Button type="submit" tone="danger" busy={busy}>{t('Record refund')}</Button></form></Modal>}</>
  );
}
