'use client';
import { useState } from 'react';
import { Badge, Button, ErrorNote, Input, Loading, Modal, formData, useAction, type Tone } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise } from '@/lib/money';
import { BillPanel } from './bill';
import { DishBrowser, DishSheet, Stepper, type Cat, type Dish, type PickedLine } from './dish-picker';

interface Item { id: string; menuItemId: string; variantId: string | null; name: string; variantName: string; addOns: { id: string; name: string }[]; qty: number; unitPricePaise: number; notes: string; status: string }
interface OrderV { id: string; status: string; ticketId: string | null; ticketNumber: number | null; items: Item[]; note: string }
export interface SessionV { id: string; status: string; label: string; table: { id: string; number: number } | null; orders: OrderV[]; runningTotalPaise: number; bills: { id: string; status: string }[] }
const TONE: Record<string, [string, Tone]> = { placed: ['Confirm at the table', 'red'], confirming: ['Confirm at the table', 'red'], preparing: ['In the kitchen', 'blue'], ready: ['Ready to serve', 'plum'], served: ['Served', 'green'], cancelled: ['Cancelled', 'grey'] };
type Draft = PickedLine & { name: string; unit: number };

/** The staff menu uses the same shape as the diner's menu. */
export function useStaffMenu() {
  const q = useApi<{ categories: (Omit<Cat, 'items'> & { items: (Omit<Dish, 'soldOut'> & { available: boolean })[] })[] }>('/menu', 'menu');
  return q.data?.categories.map((c) => ({ ...c, items: c.items.map((i) => ({ ...i, soldOut: !i.available })) })) as Cat[] | undefined;
}
export function LinePicker({ lines, setLines }: { lines: Draft[]; setLines(l: Draft[]): void }) {
  const t = useT();
  const cats = useStaffMenu();
  const [browse, setBrowse] = useState(!lines.length);
  const [dish, setDish] = useState<Dish | null>(null);
  return (
    <div>
      <ul className="divide-y divide-line">{lines.map((l, i) => <li key={i} className="flex items-center gap-3 py-2"><div className="min-w-0 flex-1"><p className="font-semibold">{l.name}</p>{l.notes && <p className="text-sm text-muted">{l.notes}</p>}<p className="num text-sm">{formatPaise(l.unit * l.qty)}</p></div>
        <Stepper min={0} qty={l.qty} label={`${t('Quantity')}: ${l.name}`} set={(qty) => setLines(qty ? lines.map((x, j) => (j === i ? { ...x, qty } : x)) : lines.filter((_, j) => j !== i))} /></li>)}</ul>
      {browse ? (cats ? <div className="mt-3 max-h-[50dvh] overflow-y-auto rounded-lg border border-line bg-page px-4 py-3"><DishBrowser compact cats={cats} onPick={(d) => (d.variants.length || d.addOns.length ? setDish(d) : setLines([...lines, { menuItemId: d.id, addOnIds: [], qty: 1, notes: '', name: d.name, unit: d.pricePaise }]))} /></div> : <Loading />)
        : <Button tone="plain" className="mt-3 w-full" onClick={() => setBrowse(true)}>{t('Add another dish')}</Button>}
      {dish && <DishSheet dish={dish} close={() => setDish(null)} add={(l) => {
        const v = dish.variants.find((x) => x.id === l.variantId);
        setLines([...lines, { ...l, name: `${dish.name}${v ? ` (${v.name})` : ''}`, unit: (v?.pricePaise ?? dish.pricePaise) + dish.addOns.filter((a) => l.addOnIds.includes(a.id)).reduce((s, a) => s + a.pricePaise, 0) }]);
        setDish(null);
      }} />}
    </div>
  );
}
const strip = (l: Draft[]) => l.map(({ name: _n, unit: _u, ...x }) => x);

function ConfirmOrder({ o, done }: { o: OrderV; done(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const start = o.items.map((i) => ({ menuItemId: i.menuItemId, variantId: i.variantId ?? undefined, addOnIds: i.addOns.map((a) => a.id), qty: i.qty, notes: i.notes, name: `${i.name}${i.variantName ? ` (${i.variantName})` : ''}`, unit: i.unitPricePaise }));
  const [lines, setLines] = useState<Draft[]>(start);
  const changed = JSON.stringify(lines) !== JSON.stringify(start);
  return (
    <Modal title={t('Check the order with the guests')} onClose={done}>
      <LinePicker lines={lines} setLines={setLines} />
      <div className="mt-4 grid gap-2">
        <Button size="lg" busy={busy} disabled={!lines.length} onClick={async () => { if (await run(() => api(`/orders/${o.id}/confirm`, 'POST', changed ? { items: strip(lines) } : {}), t('Sent to the kitchen'))) done(); }}>{t('Confirm and send to kitchen')}</Button>
        <Button tone="ghost" onClick={async () => { const reason = prompt(t('Why is this order being rejected?')); if (reason && await run(() => api(`/orders/${o.id}/reject`, 'POST', { reason }), t('Order rejected'))) done(); }}>{t('Reject order')}</Button>
      </div>
    </Modal>
  );
}
function VoidItem({ item, done }: { item: Item; done(): void }) {
  const t = useT();
  const me = useMe();
  const { busy, run } = useAction();
  const boss = me.role === 'owner' || me.role === 'manager';
  return <Modal title={t('Cancel {name}', { name: item.name })} onClose={done}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api(`/order-items/${item.id}/void`, 'POST', { reason: f.reason, ...(f.pin ? { pin: f.pin } : {}) }), t('Item cancelled'))) done(); }}>
    <Input label={t('Reason')} name="reason" required autoFocus />{!boss && <Input label={t('Manager PIN')} name="pin" type="password" inputMode="numeric" autoComplete="off" required />}
    <Button type="submit" tone="danger" busy={busy}>{t('Cancel item')}</Button></form></Modal>;
}
/** Everything about one table: orders, confirming, adding, voiding, serving, billing. */
export function SessionPanel({ id, onClose }: { id: string; onClose(): void }) {
  const t = useT();
  const q = useApi<SessionV>(`/sessions/${id}`, 'order ticket bill session alert');
  const { busy, run } = useAction();
  const [confirming, setConfirming] = useState<OrderV | null>(null);
  const [adding, setAdding] = useState<Draft[] | null>(null);
  const [voiding, setVoiding] = useState<Item | null>(null);
  const s = q.data, live = !!s?.orders.some((o) => o.status !== 'cancelled');
  return (
    <Modal wide title={s ? (s.table ? t('Table {n}', { n: s.table.number }) : s.label) : t('Loading…')} onClose={onClose}>
      {!s ? (q.error ? <ErrorNote error={q.error} /> : <Loading />) : <div className="space-y-4">
        {!s.orders.length && <p className="text-muted">{t('No orders yet.')}</p>}
        {s.orders.map((o) => { const [label, tone] = TONE[o.status]; const pending = ['placed', 'confirming'].includes(o.status); return (
          <section key={o.id} className="rounded-xl border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2"><Badge tone={tone}>{t(label)}</Badge>{o.ticketNumber && <a className="text-sm text-leaf underline" target="_blank" href={fileUrl(`/tickets/${o.ticketId}/kot.pdf`)}>KOT {o.ticketNumber}</a>}</span>
              {pending && <Button onClick={() => setConfirming(o)}>{t('Check and confirm')}</Button>}
              {o.status === 'ready' && <Button busy={busy} onClick={async () => { await run(() => api(`/tickets/${o.ticketId}/status`, 'POST', { status: 'SERVED' }), t('Marked as served')); q.reload(); }}>{t('Mark served')}</Button>}</div>
            <ul className="mt-2 divide-y divide-line">{o.items.map((i) => <li key={i.id} className={`flex items-center justify-between gap-2 py-1 ${i.status !== 'active' ? 'text-muted line-through' : ''}`}><span><span className="num font-semibold">{i.qty} × </span>{i.name}{i.variantName && ` (${i.variantName})`}{i.notes && <span className="text-chilli"> {i.notes}</span>}</span>
              <span className="flex items-center gap-1"><span className="num">{formatPaise(i.qty * i.unitPricePaise)}</span>{!pending && i.status === 'active' && s.status !== 'closed' && <Button size="sm" tone="ghost" aria-label={t('Cancel {name}', { name: i.name })} onClick={() => setVoiding(i)}>{t('Cancel')}</Button>}</span></li>)}</ul>
          </section>); })}
        {s.status !== 'closed' && <Button tone="plain" className="w-full" onClick={() => setAdding([])}>{t('Add items')}</Button>}
        {s.table && !live && s.status !== 'closed' && <Button tone="plain" className="w-full" busy={busy} onClick={async () => { if (await run(() => api(`/tables/${s.table!.id}/state`, 'POST', { state: 'vacant_clean' }), t('Table is free'))) onClose(); }}>{t('Guests left, free this table')}</Button>}
        <BillPanel sessionId={s.id} billId={s.bills[0]?.id} closed={s.status === 'closed'} hasOrders={live} before={s.runningTotalPaise} reload={q.reload} />
      </div>}
      {confirming && <ConfirmOrder o={confirming} done={() => { setConfirming(null); q.reload(); }} />}
      {voiding && <VoidItem item={voiding} done={() => { setVoiding(null); q.reload(); }} />}
      {adding && s && <Modal title={t('Add items')} onClose={() => setAdding(null)}><LinePicker lines={adding} setLines={setAdding} /><Button size="lg" className="mt-4 w-full" busy={busy} disabled={!adding.length} onClick={async () => { if (await run(() => api(`/sessions/${s.id}/orders`, 'POST', { items: strip(adding) }), t('Sent to the kitchen'))) { setAdding(null); q.reload(); } }}>{t('Send to kitchen')}</Button></Modal>}
    </Modal>
  );
}
