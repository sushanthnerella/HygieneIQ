'use client';
import { useDeferredValue, useMemo, useState } from 'react';
import { DietMark, DishPhoto } from '@/components/food';
import { Button, Modal, cx } from '@/components/ui';
import { localName, useI18n } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';

export interface Dish {
  id: string; name: string; nameHi: string; nameTe: string; descEn: string; descHi: string; descTe: string; pricePaise: number; diet: string; allergens: string[]; spiceLevel: number; art: string; photoFileId: string | null; soldOut: boolean;
  variants: { id: string; name: string; pricePaise: number }[]; addOns: { id: string; name: string; pricePaise: number }[]; badge?: string;
}
export interface Cat { id: string; name: string; nameHi: string; nameTe: string; items: Dish[] }
export interface PickedLine { menuItemId: string; variantId?: string; addOnIds: string[]; qty: number; notes: string }

export function Stepper({ qty, set, min = 1, label }: { qty: number; set(n: number): void; min?: number; label: string }) {
  const { t } = useI18n();
  return (
    <div className="inline-flex items-center rounded-lg border border-line bg-white" role="group" aria-label={label}>
      <button type="button" className="size-11 text-xl disabled:opacity-40" aria-label={t('One fewer')} disabled={qty <= min} onClick={() => set(qty - 1)}>−</button>
      <span className="num min-w-6 text-center font-semibold" aria-live="polite">{qty}</span>
      <button type="button" className="size-11 text-xl" aria-label={t('One more')} onClick={() => set(Math.min(50, qty + 1))}>+</button>
    </div>
  );
}
export const fromPrice = (d: Dish) => (d.variants.length ? Math.min(...d.variants.map((v) => v.pricePaise)) : d.pricePaise);

export function DishSheet({ dish, close, add }: { dish: Dish; close(): void; add(l: PickedLine): Promise<unknown> | void }) {
  const { t, lang } = useI18n();
  const [variantId, setVariant] = useState(dish.variants[0]?.id);
  const [addOnIds, setAddOns] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const unit = (dish.variants.find((v) => v.id === variantId)?.pricePaise ?? dish.pricePaise) + dish.addOns.filter((a) => addOnIds.includes(a.id)).reduce((s, a) => s + a.pricePaise, 0);
  const desc = (lang === 'hi' && dish.descHi) || (lang === 'te' && dish.descTe) || dish.descEn;
  const row = 'flex min-h-11 cursor-pointer items-center justify-between gap-3 border-b border-line last:border-0';
  return (
    <Modal title={localName(lang, dish)} onClose={close}>
      <div className="space-y-5">
        <div className="flex gap-4"><DishPhoto item={dish} className="size-24 shrink-0 rounded-xl" /><div><p className="flex items-center gap-2"><DietMark diet={dish.diet} />{dish.spiceLevel > 0 && <span className="text-sm text-chilli">{t(['', 'Mild', 'Medium', 'Hot'][dish.spiceLevel])}</span>}</p><p className="mt-1 text-muted">{desc}</p>
          {dish.allergens.length > 0 && <p className="mt-1 text-sm">{t('Contains')}: {dish.allergens.map((a) => t(a)).join(', ')}</p>}</div></div>
        {dish.variants.length > 0 && <fieldset><legend className="mb-1 font-semibold">{t('Size')}</legend>{dish.variants.map((v) => <label key={v.id} className={row}><span className="flex items-center gap-3"><input type="radio" name="variant" className="size-5 accent-leaf" checked={variantId === v.id} onChange={() => setVariant(v.id)} />{v.name}</span><span className="num">{formatPaise(v.pricePaise)}</span></label>)}</fieldset>}
        {dish.addOns.length > 0 && <fieldset><legend className="mb-1 font-semibold">{t('Add-ons')}</legend>{dish.addOns.map((a) => <label key={a.id} className={row}><span className="flex items-center gap-3"><input type="checkbox" className="size-5 accent-leaf" checked={addOnIds.includes(a.id)} onChange={(e) => setAddOns(e.target.checked ? [...addOnIds, a.id] : addOnIds.filter((x) => x !== a.id))} />{a.name}</span><span className="num">+{formatPaise(a.pricePaise)}</span></label>)}</fieldset>}
        <label className="block"><span className="font-semibold">{t('Note for the kitchen')}</span><input className="mt-1 min-h-11 w-full rounded-lg border border-line px-3" maxLength={200} placeholder={t('For example: less spicy')} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="flex items-center justify-between gap-3"><Stepper qty={qty} set={setQty} label={t('Quantity')} />
          <Button size="lg" className="flex-1" busy={busy} onClick={async () => { setBusy(true); await add({ menuItemId: dish.id, variantId, addOnIds, qty, notes: notes.trim() }); setBusy(false); }}>{t('Add')} <span className="num">{formatPaise(unit * qty)}</span></Button></div>
      </div>
    </Modal>
  );
}

/** Search, diet and allergen filters, category jump links, dish rows. Used by diners and by waiters adding items. */
export function DishBrowser({ cats, onPick, compact }: { cats: Cat[]; onPick(d: Dish): void; compact?: boolean }) {
  const { t, lang } = useI18n();
  const [q, setQ] = useState('');
  const [veg, setVeg] = useState(false);
  const [avoid, setAvoid] = useState<string[]>([]);
  const allergens = useMemo(() => [...new Set(cats.flatMap((c) => c.items.flatMap((i) => i.allergens)))].sort(), [cats]);
  const s = useDeferredValue(q).trim().toLowerCase(); // typing stays smooth on a slow phone; the list follows
  const shown = cats.map((c) => ({ ...c, items: c.items.filter((i) => (!veg || i.diet === 'veg') && !i.allergens.some((a) => avoid.includes(a)) && (!s || [i.name, i.nameHi, i.nameTe, i.descEn].some((x) => x.toLowerCase().includes(s)))) })).filter((c) => c.items.length);
  const chip = (on: boolean) => cx('min-h-11 shrink-0 rounded-full border px-4 font-medium', on ? 'border-leaf bg-leaf text-white' : 'border-line bg-white');
  return (
    <div>
      <div className="space-y-2">
        <input type="search" aria-label={t('Search dishes')} placeholder={t('Search dishes')} value={q} onChange={(e) => setQ(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-white px-4" />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <button type="button" aria-pressed={veg} className={chip(veg)} onClick={() => setVeg(!veg)}>{t('Veg only')}</button>
          {!compact && allergens.map((a) => <button key={a} type="button" aria-pressed={avoid.includes(a)} className={chip(avoid.includes(a))} onClick={() => setAvoid(avoid.includes(a) ? avoid.filter((x) => x !== a) : [...avoid, a])}>{t('No {x}', { x: t(a) })}</button>)}
        </div>
      </div>
      {shown.length > 1 && <nav aria-label={t('Categories')} className="sticky top-0 z-10 -mx-4 flex gap-5 overflow-x-auto border-b border-line bg-page px-4">{shown.map((c) => <a key={c.id} href={`#c-${c.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`c-${c.id}`)?.scrollIntoView({ behavior: 'smooth' }); }} className="flex min-h-11 items-center font-medium whitespace-nowrap text-leaf-dark">{localName(lang, c)}</a>)}</nav>}
      {!shown.length && <p className="p-8 text-center text-muted">{t('No dishes match. Try removing a filter.')}</p>}
      {shown.map((c) => (
        <section key={c.id} id={`c-${c.id}`} className="scroll-mt-14 pt-5">
          <h2 className="mb-1 text-xl font-bold">{localName(lang, c)}</h2>
          <ul className="divide-y divide-line">{c.items.map((i) => (
            <li key={i.id} className="flex items-center gap-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold"><DietMark diet={i.diet} /><span>{localName(lang, i)}</span></p>
                {i.badge && <p className="text-sm font-medium text-turmeric-ink">{i.badge}</p>}
                <p className="num">{i.variants.length > 0 && `${t('from')} `}{formatPaise(fromPrice(i))}</p>
                {!compact && <p className="line-clamp-2 text-sm text-muted">{(lang === 'hi' && i.descHi) || (lang === 'te' && i.descTe) || i.descEn}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-center">
                {!compact && <DishPhoto item={i} className={cx('size-24 rounded-xl', i.soldOut && 'grayscale')} />}
                {i.soldOut ? <span className="mt-1 text-sm font-semibold text-chilli">{t('Sold out')}</span>
                  : <Button size={compact ? 'md' : 'sm'} tone="plain" className={cx('font-bold text-leaf-dark', !compact && '-mt-4 min-h-11 shadow-sm')} aria-label={t('Add {name}', { name: i.name })} onClick={() => onPick(i)}>{t('Add')}</Button>}
              </div>
            </li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}
