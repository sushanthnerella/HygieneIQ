'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatDay } from '@/lib/time';
import { PhotoInput } from './compliance';
import { Badge, Button, Card, Empty, Input, Load, Modal, Select, Table, formData, useAction } from './ui';

export interface Ing { id: string; name: string; unit: string; stock: number; low: boolean; reorderLevel: number; costPaise: number; nextExpiry: string | null; expiredQty: number }
interface Batch { id: string; name: string; unit: string; batchNo: string; qtyLeft: number; expiresOn: string; daysLeft: number }
/** Grams and millilitres read better as kg and litres once they get large. */
export const amount = (q: number, unit: string) => (unit !== 'pcs' && Math.abs(q) >= 1000 ? `${(q / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${unit === 'g' ? 'kg' : 'L'}` : `${Math.round(q * 10) / 10} ${unit}`);

export function StockIn({ ings, done }: { ings: Ing[]; done(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const [f, setF] = useState({ ingredientId: '', qty: '', batchNo: '', expiresOn: '', supplier: '' });
  const [photo, setPhoto] = useState<string>();
  const [msg, setMsg] = useState('');
  const unit = ings.find((i) => i.id === f.ingredientId)?.unit;
  return <Modal title={t('Receive stock')} onClose={done}><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('/inventory/stock-in', 'POST', { ...f, qty: +f.qty * (unit === 'pcs' ? 1 : 1000), expiresOn: f.expiresOn || null, dataUrl: photo }), t('Stock added'))) done(); }}>
    <PhotoInput label={t('Photo of the label')} value={photo} onPick={async (p) => { setPhoto(p); setMsg(t('Reading the photo…')); const r = await run(() => api<{ data: { name: string; batchNo: string; expiresOn: string | null }; ingredientId: string | null }>('/inventory/ocr', 'POST', { dataUrl: p })); if (!r) return setMsg(''); setF((s) => ({ ...s, ingredientId: r.ingredientId ?? s.ingredientId, batchNo: r.data.batchNo, expiresOn: r.data.expiresOn ?? '' })); setMsg(r.data.expiresOn || r.data.batchNo ? t('Read "{name}". Check every field before saving.', { name: r.data.name }) : t('Could not read this label. Please type the details.')); }} />
    {msg && <p role="status" className="rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{msg}</p>}
    <Select label={t('Ingredient')} required value={f.ingredientId} onChange={(e) => setF({ ...f, ingredientId: e.target.value })}><option value="">{t('Choose')}</option>{ings.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
    <div className="grid grid-cols-2 gap-3"><Input label={`${t('Quantity')} (${unit === 'pcs' ? t('pieces') : unit === 'ml' ? t('litres') : t('kg')})`} type="number" min={0.001} step="any" required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /><Input label={t('Batch')} value={f.batchNo} onChange={(e) => setF({ ...f, batchNo: e.target.value })} /><Input label={t('Expires on')} type="date" value={f.expiresOn} onChange={(e) => setF({ ...f, expiresOn: e.target.value })} /><Input label={t('Supplier')} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></div>
    <Button type="submit" busy={busy}>{t('Add to stock')}</Button></form></Modal>;
}
export function UseFirst() {
  const t = useT();
  const q = useApi<{ batches: Batch[] }>('/inventory/use-first', 'inventory clock');
  const { busy, run } = useAction();
  const [waste, setWaste] = useState<Batch | null>(null);
  return <Load q={q}>{(d) => <>{d.batches.length ? <Card><Table head={[t('Ingredient'), t('Batch'), t('Left'), t('Expires'), '']}>{d.batches.map((b) => <tr key={b.id}><td className="font-medium">{b.name}</td><td>{b.batchNo || '–'}</td><td>{amount(b.qtyLeft, b.unit)}</td><td>{formatDay(b.expiresOn)} <Badge tone={b.daysLeft < 0 ? 'red' : b.daysLeft <= 3 ? 'amber' : 'grey'}>{b.daysLeft < 0 ? t('Expired, do not use') : b.daysLeft === 0 ? t('Use today') : t('{n} days left', { n: b.daysLeft })}</Badge></td><td className="text-right"><Button size="sm" tone="plain" aria-label={`${t('Record waste')}: ${b.name} ${b.batchNo}`} onClick={() => setWaste(b)}>{t('Record waste')}</Button></td></tr>)}</Table></Card> : <Empty>{t('No dated stock. Batches appear here soonest expiry first.')}</Empty>}
    {waste && <Modal title={t('Record waste: {name}', { name: `${waste.name} ${waste.batchNo}` })} onClose={() => setWaste(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/inventory/waste', 'POST', { batchId: waste.id, qty: +f.qty, reason: f.reason }), t('Waste recorded'))) { setWaste(null); q.reload(); } }}><Input label={`${t('Quantity')} (${waste.unit})`} name="qty" type="number" step="any" min={0.001} max={waste.qtyLeft} defaultValue={waste.qtyLeft} required /><Select label={t('Reason')} name="reason" defaultValue={waste.daysLeft < 0 ? 'expired' : 'spoiled'}>{['expired', 'spoiled', 'returned', 'spilled', 'other'].map((r) => <option key={r} value={r}>{t(r)}</option>)}</Select><Button type="submit" tone="danger" busy={busy}>{t('Record waste')}</Button></form></Modal>}</>}</Load>;
}
