'use client';
import { use, useEffect, useRef, useState } from 'react';
import { DinerBill } from '@/components/order/bill';
import { DietMark } from '@/components/food';
import { DishBrowser, DishSheet, Stepper, fromPrice, type Cat, type Dish, type PickedLine } from '@/components/order/dish-picker';
import { Badge, Button, Check, ErrorNote, Input, Loading, Modal, formData, useAction, type Tone } from '@/components/ui';
import { api, setTableSession, useApi, HttpError } from '@/lib/client';
import { LANGS, localName, useI18n } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';

interface OrderV { id: string; status: string; items: { id: string; name: string; variantName: string; qty: number; unitPricePaise: number; notes: string; status: string }[] }
interface State {
  outlet: { name: string }; table: { number: number } | null; session: { status: string };
  cart: { lines: { id: string; name: string; variantName: string; addOns: { name: string }[]; qty: number; unitPricePaise: number; notes: string; soldOut: boolean }[]; subtotalPaise: number };
  orders: OrderV[]; runningTotalPaise: number; customer: { phone: string; marketing: boolean } | null; bill: { status: string; totalPaise: number } | null; whatsapp: boolean;
}
const STEPS = ['placed', 'confirming', 'preparing', 'ready', 'served'];
const LABEL: Record<string, [string, Tone]> = { placed: ['Sent to your waiter', 'amber'], confirming: ['Waiter is coming to confirm', 'amber'], preparing: ['Being prepared', 'blue'], ready: ['Ready, on its way', 'plum'], served: ['Served', 'green'], cancelled: ['Cancelled', 'red'] };

function Suggest({ title, dishes, pick }: { title: string; dishes: Dish[]; pick(d: Dish): void }) {
  const { lang } = useI18n();
  if (!dishes.length) return null;
  return <section className="mb-3 rounded-xl bg-turmeric-soft p-3"><h2 className="mb-2 font-semibold text-turmeric-ink">{title}</h2><ul className="flex gap-2 overflow-x-auto">{dishes.map((d) => <li key={d.id} className="shrink-0"><button type="button" onClick={() => pick(d)} className="flex min-h-11 items-center gap-2 rounded-lg bg-white px-3 font-medium"><DietMark diet={d.diet} />{localName(lang, d)}<span className="num text-muted">{formatPaise(fromPrice(d))}</span></button></li>)}</ul></section>;
}
function Tracker({ o }: { o: OrderV }) {
  const { t } = useI18n();
  const at = STEPS.indexOf(o.status);
  const [label, tone] = LABEL[o.status];
  return (
    <li className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2"><Badge tone={tone}>{t(label)}</Badge></div>
      {at >= 0 && <div className="my-3 grid grid-cols-5 gap-1" aria-hidden>{STEPS.map((s, i) => <span key={s} className={`h-1.5 rounded-full ${i <= at ? 'bg-leaf' : 'bg-line'}`} />)}</div>}
      <ul>{o.items.map((i) => <li key={i.id} className={i.status !== 'active' ? 'text-muted line-through' : ''}><span className="num">{i.qty} × </span>{i.name}{i.variantName && ` (${i.variantName})`}{i.notes && <span className="text-muted">, {i.notes}</span>}</li>)}</ul>
    </li>
  );
}
function Table({ rescan }: { rescan(): void }) {
  const { t, lang, setLang } = useI18n();
  const { busy, run } = useAction();
  const menu = useApi<{ categories: Cat[] }>('/c/menu', 'menu');
  const q = useApi<State>('/c/state', 'order ticket session bill alert menu');
  const sug = useApi<{ popular: { id: string }[]; goesWith: { id: string }[] }>('/c/suggest', 'session order menu');
  const [dish, setDish] = useState<Dish | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [view, setView] = useState<'menu' | 'orders'>('menu');
  const placeKey = useRef(''), tail = useRef<Promise<unknown>>(Promise.resolve());
  if (!q.data || !menu.data) return q.error || menu.error ? <div className="p-4"><ErrorNote error={(q.error ?? menu.error)!} retry={() => { q.reload(); menu.reload(); }} /></div> : <Loading shape="menu" />;
  const s = q.data;
  const popular = new Set(sug.data?.popular.map((x) => x.id));
  const cats = menu.data.categories.map((c) => ({ ...c, items: c.items.map((i) => (popular.has(i.id) ? { ...i, badge: t('Popular here') } : i)) }));
  const pairs = (sug.data?.goesWith ?? []).flatMap((g) => cats.flatMap((c) => c.items).filter((i) => i.id === g.id && !i.soldOut));
  const n = s.cart.lines.reduce((x, l) => x + l.qty, 0), gone = s.cart.lines.some((l) => l.soldOut);
  const add = async (l: PickedLine) => { if (await run(() => api('/c/cart', 'POST', l), t('Added'))) { setDish(null); q.reload(); } };
  // The number changes as the guest taps. Taps are sent in order, so the last one wins, and the server's total replaces ours after it.
  const setQty = (id: string, qty: number) => {
    tail.current = tail.current.then(() => run(() => api(`/c/cart/${id}`, 'PATCH', { qty })));
    q.guess((d) => { const lines = d.cart.lines.flatMap((l) => (l.id !== id ? [l] : qty ? [{ ...l, qty }] : [])); return { ...d, cart: { lines, subtotalPaise: lines.reduce((x, l) => x + l.qty * l.unitPricePaise, 0) } }; }, tail.current);
  };
  const call = (reason: string) => run(() => api('/c/call', 'POST', { reason }), reason === 'bill' ? t('Your waiter is bringing the bill') : t('Your waiter is on the way'));
  return (
    <div className="mx-auto min-h-dvh max-w-xl pb-28">
      <header className="bg-bottle px-4 pt-4 pb-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <div><h1 className="text-2xl leading-tight font-bold">{s.outlet.name}</h1><p className="text-lg text-turmeric">{t('Table {n}', { n: s.table?.number ?? '' })}</p></div>
          <select aria-label={t('Language')} value={lang} onChange={(e) => setLang(e.target.value as 'en')} className="min-h-11 rounded-lg bg-bottle-2 px-2 text-sm">{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => call('waiter')} className="min-h-11 rounded-lg bg-white/12 font-semibold hover:bg-white/20">{t('Call waiter')}</button>
          <button type="button" onClick={() => call('bill')} disabled={!s.orders.length} className="min-h-11 rounded-lg bg-white/12 font-semibold hover:bg-white/20 disabled:opacity-50">{t('Request bill')}</button>
        </div>
      </header>
      {s.session.status === 'closed' ? (
        <div className="p-8 text-center"><h2 className="text-xl font-bold">{t('This bill is closed')}</h2><p className="mt-2 text-muted">{t('Thank you for eating with us. To order again, start a new order for this table.')}</p><div className="mt-5 text-left"><DinerBill /></div><Button className="mt-5" tone="plain" onClick={rescan}>{t('Start a new order')}</Button></div>
      ) : (
        <main className="px-4">
          <div role="tablist" className="my-3 grid grid-cols-2 rounded-lg border border-line bg-white p-1">
            {(['menu', 'orders'] as const).map((k) => <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} className={`min-h-11 rounded-md font-semibold ${view === k ? 'bg-leaf text-white' : ''}`}>{k === 'menu' ? t('Menu') : `${t('Your orders')}${s.orders.length ? ` (${s.orders.length})` : ''}`}</button>)}
          </div>
          {view === 'menu' ? <><Suggest title={t('Goes well with your order')} dishes={pairs} pick={setDish} /><DishBrowser cats={cats} onPick={setDish} /></> : (
            <div className="space-y-4">
              {!s.orders.length && <p className="p-8 text-center text-muted">{t('Nothing ordered yet. Pick something from the menu.')}</p>}
              <ul className="space-y-3">{[...s.orders].reverse().map((o) => <Tracker key={o.id} o={o} />)}</ul>
              {s.orders.length > 0 && <p className="flex justify-between text-lg font-semibold"><span>{t('Total so far, before tax')}</span><span className="num">{formatPaise(s.runningTotalPaise)}</span></p>}
              {s.orders.some((o) => o.status === 'served') || s.bill ? <DinerBill /> : s.whatsapp && <Contact s={s} reload={q.reload} />}
            </div>
          )}
        </main>
      )}
      {s.session.status !== 'closed' && n > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-xl p-3"><Button size="lg" className="w-full justify-between shadow-lg" onClick={() => { placeKey.current = crypto.randomUUID?.() ?? String(Math.random()); setCartOpen(true); }}><span>{t('View cart')} ({n})</span><span className="num">{formatPaise(s.cart.subtotalPaise)}</span></Button></div>
      )}
      {dish && <DishSheet key={dish.id} dish={dish} close={() => setDish(null)} add={add} />}
      {cartOpen && <Modal title={t('Your cart')} onClose={() => setCartOpen(false)}>
        {!s.cart.lines.length ? <p className="py-6 text-center text-muted">{t('Your cart is empty')}</p> : <>
          <p className="mb-2 text-sm text-muted">{t('Everyone at this table shares this cart.')}</p>
          <ul className="divide-y divide-line">{s.cart.lines.map((l) => <li key={l.id} className="flex items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="font-semibold">{l.name}{l.variantName && ` (${l.variantName})`}</p><p className="text-sm text-muted">{[...l.addOns.map((a) => a.name), l.notes].filter(Boolean).join(', ')}</p>{l.soldOut ? <p className="font-semibold text-chilli">{t('Not available any more')}</p> : <p className="num">{formatPaise(l.qty * l.unitPricePaise)}</p>}</div>
            {l.soldOut ? <Button tone="danger" busy={busy} aria-label={t('Remove {name}', { name: l.name })} onClick={async () => { await run(() => api(`/c/cart/${l.id}`, 'PATCH', { qty: 0 })); q.reload(); }}>{t('Remove')}</Button> : <Stepper min={0} qty={l.qty} label={`${t('Quantity')}: ${l.name}`} set={(qty) => setQty(l.id, qty)} />}</li>)}</ul>
          <Suggest title={t('Goes well with')} dishes={pairs} pick={(d) => { setCartOpen(false); setDish(d); }} />
          {gone && <p role="alert" className="mt-4 rounded-lg bg-chilli-soft p-3 text-chilli">{t('Remove the dish that is not available to place your order.')}</p>}
          <Button size="lg" className="mt-4 w-full" busy={busy} disabled={gone} onClick={async () => { if (await run(() => api('/c/orders', 'POST', { idempotencyKey: placeKey.current }), t('Order sent. Your waiter will come to confirm it.'))) { setCartOpen(false); setView('orders'); q.reload(); } }}>{t('Place order')} <span className="num">{formatPaise(s.cart.subtotalPaise)}</span></Button>
          <p className="mt-2 text-center text-sm text-muted">{t('Your waiter confirms the order at your table before cooking starts.')}</p></>}
      </Modal>}
    </div>
  );
}
function Contact({ s, reload }: { s: State; reload(): void }) {
  const { t } = useI18n();
  const { busy, run } = useAction();
  const [open, setOpen] = useState(!s.customer);
  if (s.customer && !open) return <p className="rounded-xl border border-line bg-white p-4">{t('We will send your bill to {phone}.', { phone: s.customer.phone })} <button type="button" className="min-h-11 font-semibold text-leaf underline" onClick={() => setOpen(true)}>{t('Change')}</button></p>;
  return (
    <form className="space-y-3 rounded-xl border border-line bg-white p-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/c/customer', 'POST', { phone: f.phone, marketing: !!f.marketing }), t('Saved'))) { setOpen(false); reload(); } }}>
      <h2 className="text-lg font-semibold">{t('Get the bill on WhatsApp')}</h2>
      <Input label={t('Mobile number (optional)')} name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
      <Check name="marketing" label={t('Also send me offers from this restaurant. I can reply STOP any time.')} />
      <Button type="submit" busy={busy} tone="plain">{t('Save number')}</Button>
    </form>
  );
}
export default function CustomerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { t } = useI18n();
  const [ready, setReady] = useState<string | null>(null);
  const [error, setError] = useState<HttpError | null>(null);
  const [scan, setScan] = useState(0);
  useEffect(() => {
    let off = false;
    api<{ token: string; sessionId: string }>(`/t/${token}/session`, 'POST').then((r) => { if (!off) { setTableSession(r.token); setReady(r.sessionId); } }, (e) => { if (!off) setError(e); });
    return () => { off = true; };
  }, [token, scan]);
  if (error) return <main className="mx-auto max-w-md p-6 pt-16 text-center"><h1 className="text-2xl font-bold">{t('This table link does not work')}</h1><p className="mt-3 text-muted">{error.code === 'bad_table_link' ? t('Scan the QR code on your table again, or ask a waiter for help.') : t(error.message)}</p></main>;
  return ready ? <Table key={ready} rescan={() => setScan(scan + 1)} /> : <Loading shape="menu" />;
}
