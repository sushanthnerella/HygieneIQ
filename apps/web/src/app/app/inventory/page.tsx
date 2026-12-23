'use client';
import { useState } from 'react';
import { StockIn, UseFirst, amount, type Ing } from '@/components/stock';
import { Badge, Button, Card, Input, Load, Modal, PageHead, Select, Table, Tabs, formData, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise, rupees } from '@/lib/money';
import { formatDay } from '@/lib/time';

const big = (u: string) => (u === 'pcs' ? 1 : 1000);
function Stock({ ings, reload }: { ings: Ing[]; reload(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<Ing | 'new' | null>(null);
  const [count, setCount] = useState<Ing | null>(null);
  const e0 = edit && edit !== 'new' ? edit : undefined;
  return <><div className="mb-3 flex justify-end"><Button tone="plain" onClick={() => setEdit('new')}>{t('Add ingredient')}</Button></div>
    <Card><Table right={[1, 2, 3]} head={[t('Ingredient'), t('In stock'), t('Reorder at'), t('Cost'), t('Next expiry'), '']}>{ings.map((i) => <tr key={i.id}><td className="font-medium">{i.name} {i.low && <Badge tone="red">{t('Low')}</Badge>} {i.expiredQty > 0 && <Badge tone="red">{t('{x} expired', { x: amount(i.expiredQty, i.unit) })}</Badge>}</td><td className="text-right font-semibold">{amount(i.stock, i.unit)}</td><td className="text-right">{amount(i.reorderLevel, i.unit)}</td><td className="text-right">{formatPaise(Math.round(i.costPaise * big(i.unit)))} / {i.unit === 'pcs' ? t('piece') : i.unit === 'g' ? t('kg') : 'L'}</td><td>{i.nextExpiry ? formatDay(i.nextExpiry) : '–'}</td><td className="text-right whitespace-nowrap"><Button size="sm" tone="ghost" aria-label={`${t('Count')}: ${i.name}`} onClick={() => setCount(i)}>{t('Count')}</Button><Button size="sm" tone="plain" aria-label={`${t('Edit')}: ${i.name}`} onClick={() => setEdit(i)}>{t('Edit')}</Button></td></tr>)}</Table></Card>
    {edit && <Modal title={e0?.name ?? t('Add ingredient')} onClose={() => setEdit(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e), u = e0?.unit ?? f.unit; const b = { name: f.name, reorderLevel: +f.reorder * big(u), costPaise: rupees(f.cost) / big(u), ...(e0 ? {} : { unit: u }) }; if (await run(() => api(e0 ? `/ingredients/${e0.id}` : '/ingredients', e0 ? 'PATCH' : 'POST', b), t('Saved'))) { setEdit(null); reload(); } }}><Input label={t('Name')} name="name" required defaultValue={e0?.name} autoFocus />{!e0 && <Select label={t('Measured in')} name="unit"><option value="g">{t('kg')}</option><option value="ml">{t('litres')}</option><option value="pcs">{t('pieces')}</option></Select>}<Input label={t('Reorder when stock falls to')} name="reorder" type="number" min={0} step="any" defaultValue={e0 ? e0.reorderLevel / big(e0.unit) : 0} hint={t('In kg, litres or pieces')} /><Input label={t('Cost (₹) per kg, litre or piece')} name="cost" type="number" min={0} step="0.01" defaultValue={e0 ? (e0.costPaise * big(e0.unit)) / 100 : 0} /><Button type="submit" busy={busy}>{t('Save')}</Button></form></Modal>}
    {count && <Modal title={t('Count {name}', { name: count.name })} onClose={() => setCount(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/inventory/count', 'POST', { ingredientId: count.id, counted: +f.n * big(count.unit) }), t('Stock updated'))) { setCount(null); reload(); } }}><p>{t('Records say {x}.', { x: amount(count.stock, count.unit) })}</p><Input label={t('What is on the shelf? (kg, litres or pieces)')} name="n" type="number" min={0} step="any" required autoFocus /><Button type="submit" busy={busy}>{t('Update stock')}</Button></form></Modal>}</>;
}
interface Plan { horizon: number; from: string; to: string; totalPaise: number; lines: { ingredientId: string; name: string; unit: string; needed: number; usableStock: number; buy: number; costPaise: number; useFirst: { batchNo: string; daysLeft: number } | null }[] }
function Buy() {
  const t = useT();
  const [days, setDays] = useState(3);
  const q = useApi<Plan>(`/ai/purchase-plan?days=${days}`, 'inventory');
  return <><div className="mb-3 max-w-48"><Select label={t('Plan for')} value={days} onChange={(e) => setDays(+e.target.value)}>{[1, 2, 3, 5, 7].map((n) => <option key={n} value={n}>{t('{n} days', { n })}</option>)}</Select></div><Load q={q}>{(p) => <Card title={t('Suggested purchases, {a} to {b}', { a: formatDay(p.from), b: formatDay(p.to) })} action={<strong className="num">{t('About {x}', { x: formatPaise(p.totalPaise) })}</strong>}><Table right={[1, 2, 3, 4]} head={[t('Ingredient'), t('Expected use'), t('In stock'), t('Buy'), t('Cost'), t('Use first')]}>{p.lines.map((l) => <tr key={l.ingredientId}><td className="font-medium">{l.name}</td><td className="text-right">{amount(l.needed, l.unit)}</td><td className="text-right">{amount(l.usableStock, l.unit)}</td><td className="text-right font-semibold">{l.buy ? amount(l.buy, l.unit) : '–'}</td><td className="text-right">{l.buy ? formatPaise(l.costPaise) : '–'}</td><td>{l.useFirst && <Badge tone="amber">{l.useFirst.batchNo || t('Batch')} {l.useFirst.daysLeft ? t('{n} days left', { n: l.useFirst.daysLeft }) : t('Use today')}</Badge>}</td></tr>)}</Table><p className="mt-3 text-sm text-muted">{t('Worked out from the sales forecast and your recipes. Check it before you order.')}</p></Card>}</Load></>;
}
interface W { totalPaise: number; rows: { id: string; name: string; unit: string; qty: number; reason: string; costPaise: number; createdAt: string }[] }
function Waste() { const t = useT(); const q = useApi<W>('/inventory/waste', 'inventory'); return <Load q={q}>{(d) => <Card title={t('Waste, last 30 days')} action={<strong className="num">{formatPaise(d.totalPaise)}</strong>}><Table right={[1, 3]} head={[t('Ingredient'), t('Quantity'), t('Reason'), t('Cost')]}>{d.rows.map((r) => <tr key={r.id}><td>{r.name}</td><td className="text-right">{amount(r.qty, r.unit)}</td><td>{t(r.reason)}</td><td className="text-right">{formatPaise(r.costPaise)}</td></tr>)}</Table></Card>}</Load>; }

export default function InventoryPage() {
  const t = useT();
  const q = useApi<{ ingredients: Ing[] }>('/inventory', 'inventory clock');
  const [tab, setTab] = useState<string>('first');
  const [recv, setRecv] = useState(false);
  return <><PageHead title={t('Stock')}><Button disabled={!q.data} onClick={() => setRecv(true)}>{t('Receive stock')}</Button></PageHead>
    <Tabs value={tab} onChange={setTab} tabs={[{ key: 'first', label: t('Use first') }, { key: 'stock', label: t('Ingredients') }, { key: 'buy', label: t('What to buy') }, { key: 'waste', label: t('Waste') }]} />
    {tab === 'first' && <UseFirst />}{tab === 'stock' && <Load q={q}>{(d) => <Stock ings={d.ingredients} reload={q.reload} />}</Load>}{tab === 'buy' && <Buy />}{tab === 'waste' && <Waste />}
    {recv && q.data && <StockIn ings={q.data.ingredients} done={() => { setRecv(false); q.reload(); }} />}</>;
}
