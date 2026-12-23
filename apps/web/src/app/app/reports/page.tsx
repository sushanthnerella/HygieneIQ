'use client';
import { useState } from 'react';
import { Card, Empty, Input, Load, PageHead, Select, Table, btn } from '@/components/ui';
import { fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';

const LIST = [['sales-by-day', 'Sales by day'], ['sales-by-item', 'Sales by dish'], ['sales-by-category', 'Sales by category'], ['sales-by-payment', 'Sales by payment method'], ['attendance', 'Staff attendance'], ['payroll', 'Payroll register'], ['wastage', 'Wastage'], ['feedback', 'Customer feedback'], ['table-times', 'Table times']];
interface R { title: string; head: string[]; money: number[]; rows: (string | number)[][]; from: string; to: string }
export default function ReportsPage() {
  const t = useT();
  const [name, setName] = useState('sales-by-day');
  const [r, setR] = useState<{ from?: string; to?: string }>({});
  const qs = `?${new URLSearchParams(Object.entries(r).filter(([, v]) => v) as [string, string][])}`;
  const q = useApi<R>(`/reports/${name}${qs}`, 'bill');
  return <><PageHead title={t('Reports')}><a className={btn('plain')} href={fileUrl(`/reports/${name}.csv${qs}`)}>{t('Download CSV')}</a><a className={btn('plain')} target="_blank" href={fileUrl(`/reports/${name}.pdf${qs}`)}>{t('Open PDF')}</a></PageHead>
    <div className="mb-4 grid gap-3 sm:grid-cols-3"><Select label={t('Report')} value={name} onChange={(e) => setName(e.target.value)}>{LIST.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select><Input label={t('From')} type="date" value={r.from ?? q.data?.from ?? ''} onChange={(e) => setR({ ...r, from: e.target.value })} /><Input label={t('To')} type="date" value={r.to ?? q.data?.to ?? ''} onChange={(e) => setR({ ...r, to: e.target.value })} /></div>
    <Load q={q}>{(d) => d.rows.length ? <Card><Table right={d.money} head={d.head.map((h) => t(h))}>{d.rows.map((row, i) => <tr key={i}>{row.map((v, k) => <td key={k} className={d.money.includes(k) ? 'text-right' : ''}>{d.money.includes(k) ? formatPaise(v as number) : v}</td>)}</tr>)}</Table></Card> : <Empty>{t('Nothing recorded in this period.')}</Empty>}</Load></>;
}
