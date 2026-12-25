'use client';
import { useRef, useState } from 'react';
import { DietMark, DishPhoto } from '@/components/food';
import { Badge, Button, Check, Empty, Input, Load, Modal, PageHead, Select, Textarea, cx, formData, useAction } from '@/components/ui';
import { api, readImage, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise, rupees } from '@/lib/money';
import { useMe } from '@/lib/me';

interface AdminItem {
  id: string; categoryId: string; name: string; nameHi: string; nameTe: string; descEn: string; descHi: string; descTe: string; pricePaise: number; gstBp: number; hsn: string; diet: string;
  allergens: string[]; menuPeriods: string[]; spiceLevel: number; art: string; photoFileId: string | null; available: boolean;
  variants: { id: string; name: string; pricePaise: number; recipeMult: number }[]; addOns: { id: string; name: string; pricePaise: number }[]; recipe: { qty: number; ingredient: { id: string; name: string; unit: string } }[];
}
interface MenuData { categories: { id: string; name: string; items: AdminItem[] }[] }
const ALLERGENS = ['milk', 'gluten', 'nuts', 'egg', 'soy', 'fish', 'shellfish', 'sesame', 'mustard'];
const ARTS = ['bowl', 'bread', 'rice', 'dosa', 'skewer', 'sweet', 'glass'];

/** `id` ties a row to the saved size or add-on, so renaming it does not break carts, orders or recipes that use it. */
interface PriceRow { id?: string; name: string; rupee: string; mult?: string }
function PriceRows({ title, add, rows, set, portions }: { title: string; add: string; rows: PriceRow[]; set(r: PriceRow[]): void; portions?: boolean }) {
  const t = useT();
  return (
    <fieldset className="space-y-2"><legend className="text-sm font-medium">{title}</legend>
      {portions && rows.length > 0 && <p className="text-sm text-muted">{t('Name, price in ₹, and portion of the recipe (1 is the full recipe, 0.5 is half).')}</p>}
      {rows.map((r, i) => <div key={i} className="flex gap-2">
        <input aria-label={`${title}: ${t('name')}`} required className="min-h-11 min-w-0 flex-1 rounded-lg border border-line px-3" value={r.name} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
        <input aria-label={`${title}: ${t('price in ₹')}`} required type="number" min={0} step="0.01" className="min-h-11 w-28 rounded-lg border border-line px-3" value={r.rupee} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, rupee: e.target.value } : x)))} />
        {portions && <input aria-label={`${title}: ${t('portion of the recipe')}`} title={t('How much of the recipe this size uses: 0.5 is half, 2 is double')} required type="number" min={0.1} max={10} step="any" className="min-h-11 w-20 rounded-lg border border-line px-3" value={r.mult ?? '1'} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, mult: e.target.value } : x)))} />}
        <Button tone="plain" aria-label={t('Remove {name}', { name: r.name })} onClick={() => set(rows.filter((_, j) => j !== i))}>×</Button>
      </div>)}
      <Button size="sm" tone="ghost" onClick={() => set([...rows, { name: '', rupee: '' }])}>{add}</Button>
    </fieldset>
  );
}
function ItemForm({ item, categoryId, cats, close }: { item?: AdminItem; categoryId?: string; cats: MenuData['categories']; close(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const rows = (x?: { id: string; name: string; pricePaise: number; recipeMult?: number }[]): PriceRow[] => (x ?? []).map((v) => ({ id: v.id, name: v.name, rupee: String(v.pricePaise / 100), ...(v.recipeMult !== undefined ? { mult: String(v.recipeMult) } : {}) }));
  const [variants, setVariants] = useState(rows(item?.variants));
  const [addOns, setAddOns] = useState(rows(item?.addOns));
  const [photo, setPhoto] = useState<File | null>(null);
  const [desc, setDesc] = useState({ descEn: item?.descEn ?? '', descHi: item?.descHi ?? '', descTe: item?.descTe ?? '' });
  const [name, setName] = useState(item?.name ?? '');
  const [recipe, setRecipe] = useState((item?.recipe ?? []).map((r) => ({ ingredientId: r.ingredient.id, qty: String(r.qty) })));
  const me = useMe();
  const ings = useApi<{ ingredients: { id: string; name: string; unit: string }[] }>(me.outlet!.features.inventory ? '/inventory' : null).data?.ingredients ?? [];
  const write = async () => {
    const r = await run(() => api<{ data: { en: string; hi: string; te: string }; model: string }>('/ai/describe', 'POST', { name, nameHi: form.current?.nameHi.value, nameTe: form.current?.nameTe.value, diet: form.current?.diet.value, spiceLevel: +(form.current?.spiceLevel.value ?? 0), ingredients: recipe.flatMap((l) => ings.find((i) => i.id === l.ingredientId)?.name ?? []) }), t('Draft written. Check that it is true, in every language, before you save.'));
    if (r) setDesc({ descEn: r.data.en, descHi: r.data.hi, descTe: r.data.te });
  };
  const form = useRef<HTMLFormElement>(null);
  const toPrice = (r: PriceRow[]) => r.map((v) => ({ ...(v.id ? { id: v.id } : {}), name: v.name, pricePaise: rupees(v.rupee), ...(v.mult ? { recipeMult: +v.mult } : {}) }));
  return (
    <form ref={form} className="space-y-4" onSubmit={async (e) => {
      const el = e.currentTarget;
      const f = formData(e);
      const list = (n: string) => new FormData(el).getAll(n) as string[];
      const body = {
        categoryId: f.categoryId, name, nameHi: f.nameHi, nameTe: f.nameTe, ...desc, pricePaise: rupees(f.price), gstBp: Math.round(+f.gst * 100), hsn: f.hsn, diet: f.diet, spiceLevel: +f.spiceLevel, art: f.art,
        allergens: list('allergens'), menuPeriods: list('periods'), variants: toPrice(variants), addOns: toPrice(addOns),
      };
      const ok = await run(async () => {
        const r = await api<{ id: string }>(item ? `/menu/items/${item.id}` : '/menu/items', item ? 'PATCH' : 'POST', body);
        if (ings.length) await api(`/menu/items/${r.id}/recipe`, 'PUT', { lines: recipe.filter((l) => l.ingredientId && +l.qty > 0).map((l) => ({ ingredientId: l.ingredientId, qty: +l.qty })) });
        if (photo) await api(`/menu/items/${r.id}/photo`, 'POST', { dataUrl: await readImage(photo, 900) });
        return true;
      }, t('Saved'));
      if (ok) close();
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('Dish name')} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <Select label={t('Category')} name="categoryId" defaultValue={item?.categoryId ?? categoryId}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Input label={t('Name in Hindi')} name="nameHi" defaultValue={item?.nameHi} /><Input label={t('Name in Telugu')} name="nameTe" defaultValue={item?.nameTe} />
        <Input label={t('Price (₹)')} name="price" type="number" min={0} step="0.01" required defaultValue={item ? item.pricePaise / 100 : ''} />
        <div className="grid grid-cols-2 gap-4"><Input label={t('GST %')} name="gst" type="number" min={0} max={40} step="0.01" defaultValue={item ? item.gstBp / 100 : 5} /><Input label="HSN/SAC" name="hsn" defaultValue={item?.hsn ?? '996331'} /></div>
        <Select label={t('Type')} name="diet" defaultValue={item?.diet ?? 'veg'}><option value="veg">{t('Veg')}</option><option value="egg">{t('Egg')}</option><option value="nonveg">{t('Non-veg')}</option></Select>
        <Select label={t('Spice level')} name="spiceLevel" defaultValue={item?.spiceLevel ?? 0}>{[t('None'), t('Mild'), t('Medium'), t('Hot')].map((x, i) => <option key={i} value={i}>{x}</option>)}</Select>
      </div>
      {me.outlet!.features.ai && <div className="flex justify-end"><Button size="sm" tone="plain" busy={busy} disabled={!name.trim()} onClick={write}>{t('Write description with AI')}</Button></div>}
      <Textarea label={t('Description')} value={desc.descEn} onChange={(e) => setDesc({ ...desc, descEn: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-2"><Textarea label={t('Description in Hindi')} value={desc.descHi} onChange={(e) => setDesc({ ...desc, descHi: e.target.value })} /><Textarea label={t('Description in Telugu')} value={desc.descTe} onChange={(e) => setDesc({ ...desc, descTe: e.target.value })} /></div>
      <PriceRows title={t('Sizes')} add={t('Add a size')} rows={variants} set={setVariants} portions />
      <PriceRows title={t('Add-ons')} add={t('Add an add-on')} rows={addOns} set={setAddOns} />
      {ings.length > 0 && <fieldset className="space-y-2"><legend className="text-sm font-medium">{t('Recipe for one portion')}</legend><p className="text-sm text-muted">{t('Stock goes down by this much each time the dish is ordered.')}</p>
        {recipe.map((l, i) => <div key={i} className="flex gap-2"><select aria-label={t('Ingredient')} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-white px-3" value={l.ingredientId} onChange={(e) => setRecipe(recipe.map((x, j) => (j === i ? { ...x, ingredientId: e.target.value } : x)))}><option value="">{t('Choose')}</option>{ings.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select><input aria-label={t('Quantity')} type="number" min={0} step="any" className="min-h-11 w-24 rounded-lg border border-line px-3" value={l.qty} onChange={(e) => setRecipe(recipe.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /><span className="w-8 content-center text-muted">{ings.find((g) => g.id === l.ingredientId)?.unit}</span><Button tone="plain" aria-label={t('Remove ingredient')} onClick={() => setRecipe(recipe.filter((_, j) => j !== i))}>×</Button></div>)}
        <Button size="sm" tone="ghost" onClick={() => setRecipe([...recipe, { ingredientId: '', qty: '' }])}>{t('Add an ingredient')}</Button></fieldset>}
      <fieldset><legend className="text-sm font-medium">{t('Allergens')}</legend><div className="flex flex-wrap gap-x-5">{ALLERGENS.map((a) => <Check key={a} name="allergens" value={a} defaultChecked={item?.allergens.includes(a)} label={t(a)} />)}</div></fieldset>
      <fieldset><legend className="text-sm font-medium">{t('Served only during')}</legend><p className="text-sm text-muted">{t('Leave all unticked to serve all day')}</p><div className="flex flex-wrap gap-x-5">{['breakfast', 'lunch', 'dinner'].map((a) => <Check key={a} name="periods" value={a} defaultChecked={item?.menuPeriods.includes(a)} label={t(a)} />)}</div></fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('Photo')} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        <Select label={t('Drawing when there is no photo')} name="art" defaultValue={item?.art ?? 'bowl'}>{ARTS.map((a) => <option key={a} value={a}>{t(a)}</option>)}</Select>
      </div>
      <div className="flex justify-end gap-2"><Button tone="plain" onClick={close}>{t('Cancel')}</Button><Button type="submit" busy={busy}>{t('Save dish')}</Button></div>
    </form>
  );
}
export default function MenuPage() {
  const t = useT();
  const me = useMe();
  const canEdit = me.role !== 'cashier';
  const q = useApi<MenuData>('/menu', 'menu');
  const { run } = useAction();
  const [edit, setEdit] = useState<{ item?: AdminItem; categoryId?: string } | null>(null);
  const addCat = async () => { const n = prompt(t('Category name')); if (n) { await run(() => api('/menu/categories', 'POST', { name: n }), t('Category added')); q.reload(); } };
  return (
    <>
      <PageHead title={t('Menu')} sub={t('Changes show on customers’ phones straight away.')}>
        {canEdit && <><Button tone="plain" onClick={addCat}>{t('Add category')}</Button><Button disabled={!q.data?.categories.length} onClick={() => setEdit({})}>{t('Add dish')}</Button></>}
      </PageHead>
      <Load q={q}>{(d) => d.categories.length ? <div className="space-y-8">{d.categories.map((c) => (
        <section key={c.id}>
          <h2 className="mb-2 text-xl font-semibold">{c.name}</h2>
          {!c.items.length && <p className="text-muted">{t('No dishes here yet.')}</p>}
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {c.items.map((i) => (
              <li key={i.id} className={cx('flex flex-wrap items-center gap-3 p-3', !i.available && 'bg-page')}>
                <DishPhoto item={i} className="size-14 rounded-lg" />
                <div className="min-w-40 flex-1">
                  <p className="flex items-center gap-2 font-semibold"><DietMark diet={i.diet} />{i.name}</p>
                  <p className="text-sm text-muted">{i.variants.length ? i.variants.map((v) => `${v.name} ${formatPaise(v.pricePaise)}`).join(', ') : formatPaise(i.pricePaise)}{i.menuPeriods.length > 0 && ` · ${i.menuPeriods.map((p) => t(p)).join(', ')}`}</p>
                </div>
                {!i.available && <Badge tone="red">{t('Sold out')}</Badge>}
                <Button size="sm" tone="plain" aria-label={`${i.available ? t('Mark sold out') : t('Mark available')}: ${i.name}`} onClick={() => q.guess((m) => ({ ...m, categories: m.categories.map((k) => ({ ...k, items: k.items.map((x) => (x.id === i.id ? { ...x, available: !i.available } : x)) })) }), run(() => api(`/menu/items/${i.id}`, 'PATCH', { available: !i.available })))}>{i.available ? t('Mark sold out') : t('Mark available')}</Button>
                {canEdit && <><Button size="sm" tone="plain" aria-label={`${t('Edit')}: ${i.name}`} onClick={() => setEdit({ item: i })}>{t('Edit')}</Button>
                  <Button size="sm" tone="ghost" aria-label={`${t('Remove')}: ${i.name}`} onClick={() => { if (confirm(t('Remove {name} from the menu?', { name: i.name }))) void run(() => api(`/menu/items/${i.id}`, 'DELETE'), t('Removed from the menu')); }}>{t('Remove')}</Button></>}
              </li>
            ))}
          </ul>
        </section>
      ))}</div> : <Empty action={canEdit && <Button onClick={addCat}>{t('Add category')}</Button>}>{t('Your menu is empty. Start with a category such as Starters.')}</Empty>}</Load>
      {edit && q.data && <Modal wide title={edit.item ? edit.item.name : t('Add dish')} onClose={() => setEdit(null)}><ItemForm {...edit} cats={q.data.categories} close={() => { setEdit(null); q.reload(); }} /></Modal>}
    </>
  );
}
