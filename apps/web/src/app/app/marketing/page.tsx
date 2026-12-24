'use client';
import { useState } from 'react';
import { DishPhoto } from '@/components/food';
import { Badge, Button, Card, Empty, Input, Load, Modal, PageHead, Select, Table, Tabs, Textarea, formData, useAction, type Tone } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { LANGS, useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise, rupees } from '@/lib/money';
import { formatDateTime, formatDay } from '@/lib/time';

interface Coupon { id: string; code: string; kind: string; value: number; minBillPaise: number; maxRedemptions: number | null; validTo: string | null; active: boolean; redeemed: number; revenuePaise: number }
interface Post { id: string; title: string; caption: string; hashtags: string[]; status: string; scheduledAt: string | null; publishedAt: string | null; provider: string; error: string; couponId: string | null; redeemed: number; revenuePaise: number; item: { name: string; art: string; photoFileId: string | null } | null }
const ST: Record<string, [string, Tone]> = { draft: ['Draft', 'grey'], scheduled: ['Scheduled', 'blue'], publishing: ['Publishing', 'blue'], published: ['Published', 'green'], failed: ['Failed', 'red'] };

function NewPost({ coupons, close }: { coupons: Coupon[]; close(): void }) {
  const t = useT();
  const me = useMe();
  const menu = useApi<{ categories: { items: { id: string; name: string }[] }[] }>('/menu').data;
  const { busy, run } = useAction();
  const [f, setF] = useState({ menuItemId: '', offer: '', couponId: '', lang: 'en', caption: '', hashtags: '', when: '' });
  const put = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const [note, setNote] = useState('');
  const save = async (publish: boolean) => {
    const ok = await run(async () => {
      const p = await api<{ id: string }>('/marketing/posts', 'POST', { title: f.offer || menu?.categories.flatMap((c) => c.items).find((i) => i.id === f.menuItemId)?.name || t('Post'), menuItemId: f.menuItemId || null, lang: f.lang, caption: f.caption, hashtags: f.hashtags.split(/\s+/).filter(Boolean), couponId: f.couponId || null, scheduledAt: !publish && f.when ? new Date(new Date(f.when).getTime()).toISOString() : null });
      if (publish) await api(`/marketing/posts/${p.id}/publish`, 'POST');
      return true;
    }, publish ? t('Published') : t('Saved'));
    if (ok) close();
  };
  return <Modal wide title={t('New Instagram post')} onClose={close}><div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2"><Select label={t('Dish')} value={f.menuItemId} onChange={put('menuItemId')}><option value="">{t('No dish')}</option>{menu?.categories.flatMap((c) => c.items).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select><Input label={t('Offer or occasion')} value={f.offer} onChange={put('offer')} placeholder={t('Weekend Biryani Offer')} />
      <Select label={t('Coupon')} value={f.couponId} onChange={put('couponId')}><option value="">{t('No coupon')}</option>{coupons.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select><Select label={t('Language')} value={f.lang} onChange={put('lang')}>{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select></div>
    <Button tone="plain" busy={busy} disabled={!f.menuItemId && !f.offer} onClick={async () => { const r = await run(() => api<{ data: { caption: string; hashtags: string[] }; model: string }>('/marketing/caption', 'POST', { menuItemId: f.menuItemId || undefined, offer: f.offer, couponCode: coupons.find((c) => c.id === f.couponId)?.code ?? '', lang: f.lang })); if (r) { setF({ ...f, caption: r.data.caption, hashtags: r.data.hashtags.join(' ') }); setNote(f.lang === 'en' ? t('Draft written. Read it before you post.') : t('Draft written. Ask someone who reads this language to check it before you post.')); } }}>{t('Write caption with AI')}</Button>
    {note && <p role="status" className="rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{note}</p>}
    <Textarea label={t('Caption')} rows={5} value={f.caption} onChange={put('caption')} /><Input label={t('Hashtags')} value={f.hashtags} onChange={put('hashtags')} /><Input label={t('Post later at')} type="datetime-local" value={f.when} onChange={put('when')} hint={t('Uses this device’s clock')} />
    <div className="flex flex-wrap justify-end gap-2"><Button tone="plain" busy={busy} disabled={!f.caption.trim()} onClick={() => save(false)}>{f.when ? t('Schedule') : t('Save draft')}</Button><Button busy={busy} disabled={!f.caption.trim()} onClick={() => save(true)}>{t('Publish now')}</Button></div>{me.outlet?.isDemo && <p className="text-sm text-muted">{t('Demo: posts appear only in the feed here, not on Instagram.')}</p>}</div></Modal>;
}
function Posts() {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = useApi<{ provider: string; posts: Post[] }>('/marketing/posts', 'marketing');
  const c = useApi<{ coupons: Coupon[] }>('/coupons', 'marketing');
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  return <><div className="mb-3 flex justify-end"><Button disabled={!c.data} onClick={() => setOpen(true)}>{t('New post')}</Button></div><Load q={q}>{(d) => d.posts.length ? <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{d.posts.map((p) => <li key={p.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-white">{p.item && <DishPhoto item={p.item} className="aspect-square w-full" />}
    <div className="flex flex-1 flex-col gap-2 p-4"><p className="flex flex-wrap items-center gap-2"><Badge tone={ST[p.status][1]}>{t(ST[p.status][0])}</Badge>{p.status === 'published' && p.provider === 'mock' && <Badge>{t('Simulated')}</Badge>}<span className="text-sm text-muted">{p.publishedAt ? formatDateTime(new Date(p.publishedAt), tz) : p.scheduledAt ? formatDateTime(new Date(p.scheduledAt), tz) : ''}</span></p><h3 className="font-semibold">{p.title}</h3><p className="whitespace-pre-line">{p.caption}</p><p className="text-sm break-words text-tide">{p.hashtags.join(' ')}</p>{p.error && <p className="text-sm text-chilli">{p.error}</p>}
      {p.couponId && p.status === 'published' && <p className="mt-auto text-sm font-medium">{t('{n} coupons used, {x} in sales', { n: p.redeemed, x: formatPaise(p.revenuePaise) })}</p>}
      {['draft', 'scheduled', 'failed'].includes(p.status) && <div className="mt-auto flex gap-2"><Button size="sm" onClick={async () => { await run(() => api(`/marketing/posts/${p.id}/publish`, 'POST')); q.reload(); }}>{t('Publish now')}</Button><Button size="sm" tone="ghost" onClick={async () => { await run(() => api(`/marketing/posts/${p.id}`, 'DELETE')); q.reload(); }}>{t('Delete')}</Button></div>}</div></li>)}</ul> : <Empty>{t('No posts yet. Pick a dish and let AI write the first draft.')}</Empty>}</Load>
    {open && c.data && <NewPost coupons={c.data.coupons} close={() => { setOpen(false); q.reload(); }} />}</>;
}
function Coupons() {
  const t = useT();
  const q = useApi<{ coupons: Coupon[] }>('/coupons', 'marketing');
  const { busy, run } = useAction();
  const [add, setAdd] = useState(false);
  return <><div className="mb-3 flex justify-end"><Button onClick={() => setAdd(true)}>{t('New coupon')}</Button></div><Load q={q}>{(d) => d.coupons.length ? <Card><Table right={[3, 4]} head={[t('Code'), t('Discount'), t('Limits'), t('Used'), t('Sales'), '']}>{d.coupons.map((c) => <tr key={c.id} className={c.active ? '' : 'text-muted'}><td className="font-bold">{c.code}</td><td>{c.kind === 'percent' ? `${c.value / 100}%` : formatPaise(c.value)}</td><td className="text-sm">{[c.minBillPaise ? t('bill over {x}', { x: formatPaise(c.minBillPaise) }) : '', c.maxRedemptions ? t('{n} uses', { n: c.maxRedemptions }) : '', c.validTo ? t('until {d}', { d: formatDay(c.validTo) }) : ''].filter(Boolean).join(', ') || '–'}</td><td className="text-right">{c.redeemed}</td><td className="text-right">{formatPaise(c.revenuePaise)}</td><td className="text-right"><Button size="sm" tone="plain" aria-label={`${c.active ? t('Stop') : t('Start again')}: ${c.code}`} onClick={async () => { await run(() => api(`/coupons/${c.id}`, 'PATCH', { active: !c.active })); q.reload(); }}>{c.active ? t('Stop') : t('Start again')}</Button></td></tr>)}</Table></Card> : <Empty>{t('No coupons yet. Staff type the code when they make the bill.')}</Empty>}</Load>
    {add && <Modal title={t('New coupon')} onClose={() => setAdd(false)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/coupons', 'POST', { code: f.code, kind: f.kind, value: f.kind === 'percent' ? Math.round(+f.value * 100) : rupees(f.value), minBillPaise: rupees(f.min || 0), maxRedemptions: f.max ? +f.max : null, validTo: f.to || null }), t('Coupon created'))) { setAdd(false); q.reload(); } }}><Input label={t('Code')} name="code" required autoCapitalize="characters" placeholder="BIRYANI15" /><div className="grid grid-cols-2 gap-3"><Select label={t('Type')} name="kind"><option value="percent">{t('Percent')}</option><option value="flat">{t('Rupees')}</option></Select><Input label={t('Amount')} name="value" type="number" min={1} step="0.01" required /><Input label={t('Smallest bill (₹)')} name="min" type="number" min={0} /><Input label={t('Most uses')} name="max" type="number" min={1} /></div><Input label={t('Last day')} name="to" type="date" /><Button type="submit" busy={busy}>{t('Create coupon')}</Button></form></Modal>}</>;
}
const KIND: Record<string, [string, string]> = { miss_you: ['We miss you', 'Hi {name}, it has been a while. Come and see us this week.'], birthday: ['Birthday today', 'Happy birthday {name}! Have a dessert on us today.'], launch: ['New dish', 'Hi {name}, we have something new on the menu. Come and try it.'], slow_day: ['Quiet-time offer', 'Hi {name}, skip the rush and visit us in the quiet hours.'] };
function Campaigns() {
  const t = useT();
  const q = useApi<{ campaigns: { id: string; name: string; kind: string; status: string; sent: number; skipped: number; message: string; sentAt: string | null }[]; optedIn: number; customers: number }>('/campaigns', 'marketing');
  const quiet = useApi<{ suggestion: { dayKey: string; day: string; orders: number; slot: string | null } | null }>('/campaigns/quiet-times');
  const { busy, run } = useAction();
  const [f, setF] = useState<{ kind: string; name: string; message: string; awayDays: number } | null>(null);
  const [who, setWho] = useState<{ audience: number; withoutConsent: number } | null>(null);
  const start = (kind: string, message = KIND[kind][1]) => { setWho(null); setF({ kind, name: t(KIND[kind][0]), message, awayDays: 30 }); };
  return <Load q={q}>{(d) => <div className="space-y-5"><p className="max-w-[70ch] text-muted">{t('{a} of {b} customers ticked the box to get offers. Only they are messaged, and anyone who replies STOP is removed at once.', { a: d.optedIn, b: d.customers })}</p>
    <div className="flex flex-wrap gap-2">{Object.entries(KIND).map(([k, [l]]) => <Button key={k} tone="plain" onClick={() => start(k)}>{t(l)}</Button>)}</div>
    {quiet.data?.suggestion && <p className="flex flex-wrap items-center gap-3 rounded-lg bg-turmeric-soft p-3 text-turmeric-ink"><span>{t('{day} looks quiet: about {n} orders expected.', { day: `${t(quiet.data.suggestion.day)} ${formatDay(quiet.data.suggestion.dayKey)}`, n: quiet.data.suggestion.orders })}</span><Button size="sm" tone="plain" onClick={() => start('slow_day', `Hi {name}, visit us on ${quiet.data!.suggestion!.day}${quiet.data!.suggestion!.slot ? ` between ${quiet.data!.suggestion!.slot}` : ''} and skip the rush.`)}>{t('Write an offer for it')}</Button></p>}
    {d.campaigns.length > 0 && <Card title={t('Campaigns')}><ul className="divide-y divide-line">{d.campaigns.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">{c.name}</p><p className="text-sm text-muted">{c.message}</p></div>{c.status === 'sent' ? <Badge tone="green">{t('Sent to {n}, {m} skipped without consent', { n: c.sent, m: c.skipped })}</Badge> : <Button size="sm" busy={busy} onClick={async () => { await run(() => api(`/campaigns/${c.id}/send`, 'POST'), t('Campaign sent')); q.reload(); }}>{t('Send now')}</Button>}</li>)}</ul></Card>}
    <Card title={t('Delete a guest’s data')}><p className="mb-3 text-muted">{t('If a guest asks, this removes their number, name and messages. Bills stay without them.')}</p><form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => { const el = e.currentTarget, b = formData(e); if (confirm(t('Delete this guest’s data? This cannot be undone.')) && await run(() => api('/customers/forget', 'POST', b), t('Guest data deleted'))) { el.reset(); q.reload(); } }}><Input label={t('Mobile number')} name="phone" type="tel" required /><Button type="submit" tone="danger" busy={busy}>{t('Delete data')}</Button></form></Card>
    {f && <Modal title={f.name} onClose={() => setF(null)}><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!who) { const r = await run(() => api<{ audience: number; withoutConsent: number }>('/campaigns/preview', 'POST', f)); if (r) setWho(r); return; } if (await run(async () => { const c = await api<{ id: string }>('/campaigns', 'POST', f); return api(`/campaigns/${c.id}/send`, 'POST'); }, t('Campaign sent'))) { setF(null); q.reload(); } }}>
      <Textarea label={t('Message')} required value={f.message} onChange={(e) => { setWho(null); setF({ ...f, message: e.target.value }); }} hint={t('{name} becomes the customer’s name. "Reply STOP to opt out" is added for you.', { name: '{name}' })} />{f.kind === 'miss_you' && <Input label={t('Days since their last visit')} type="number" min={1} max={365} value={f.awayDays} onChange={(e) => { setWho(null); setF({ ...f, awayDays: +e.target.value }); }} />}
      {who && <p className="rounded-lg bg-mint p-3">{t('Goes to {a} customers. {b} more match but did not agree to offers, so they are skipped.', { a: who.audience, b: who.withoutConsent })}</p>}<Button type="submit" busy={busy} disabled={who?.audience === 0}>{who ? t('Send to {n} customers', { n: who.audience }) : t('See who gets it')}</Button></form></Modal>}</div>}</Load>;
}
export default function MarketingPage() {
  const t = useT();
  const [tab, setTab] = useState<string>('posts');
  return <><PageHead title={t('Marketing')} /><Tabs value={tab} onChange={setTab} tabs={[{ key: 'posts', label: 'Instagram' }, { key: 'coupons', label: t('Coupons') }, { key: 'campaigns', label: t('Bring guests back') }]} />{tab === 'posts' && <Posts />}{tab === 'coupons' && <Coupons />}{tab === 'campaigns' && <Campaigns />}</>;
}
