'use client';
import { useState } from 'react';
import { Button, Check, Input, Modal, Select, cx, formData, useAction } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise, rupees } from '@/lib/money';
import { formatDateTime } from '@/lib/time';

export interface BillData {
  outlet: { name: string; address: string; gstin: string; fssaiNo: string; phone: string; timezone: string };
  bill: {
    id: string; invoiceNo: string; status: string; issuedAt: string; table: number | null; label: string; lines: { id: string; name: string; hsn: string; qty: number; unitPricePaise: number; amountPaise: number; gstBp: number }[];
    subtotalPaise: number; discountPaise: number; discountReason: string; serviceChargePaise: number; taxablePaise: number; roundOffPaise: number; totalPaise: number; paidPaise: number;
    taxBreakup: { gstBp: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }[]; payments: { id: string; token: string; method: string; status: string; amountPaise: number; label: string }[];
  } | null;
  feedbackUrl: string | null; publicToken: string;
  /** direct: guests pay the restaurant's own UPI ID and staff confirm it arrived. */
  payMode: 'mock' | 'direct' | 'razorpay'; canPayOnline: boolean; whatsapp: boolean;
}
const Row = ({ l, v, strong }: { l: string; v: number; strong?: boolean }) => <div className={cx('flex justify-between gap-4', strong && 'border-t border-ink pt-2 text-xl font-bold')}><dt>{l}</dt><dd className="num">{formatPaise(v)}</dd></div>;
export function Invoice({ d }: { d: BillData }) {
  const t = useT();
  const b = d.bill!;
  return (
    <article className="rounded-xl border border-line bg-white p-5">
      <header className="border-b border-dashed border-line pb-3 text-center"><h2 className="text-lg font-bold">{d.outlet.name}</h2><p className="text-sm text-muted">{d.outlet.address}</p><p className="text-sm text-muted">{d.outlet.gstin && `GSTIN ${d.outlet.gstin}`}{d.outlet.fssaiNo && `, FSSAI ${d.outlet.fssaiNo}`}</p></header>
      <div className="flex flex-wrap justify-between gap-x-4 border-b border-dashed border-line py-3 text-sm"><span>{t('Tax invoice')} <strong className="num">{b.invoiceNo}</strong></span><span>{b.table ? t('Table {n}', { n: b.table }) : b.label}</span><span>{formatDateTime(new Date(b.issuedAt), d.outlet.timezone)}</span></div>
      <ul className="space-y-2 border-b border-dashed border-line py-3">{b.lines.map((l) => <li key={l.id} className="flex justify-between gap-4"><span>{l.name}<span className="num block text-sm text-muted">{l.qty} × {formatPaise(l.unitPricePaise)}, SAC {l.hsn}</span></span><span className="num">{formatPaise(l.amountPaise)}</span></li>)}</ul>
      <dl className="space-y-1 pt-3"><Row l={t('Subtotal')} v={b.subtotalPaise} />{b.discountPaise > 0 && <Row l={`${t('Discount')} (${b.discountReason})`} v={-b.discountPaise} />}{b.serviceChargePaise > 0 && <Row l={t('Service charge (optional)')} v={b.serviceChargePaise} />}<Row l={t('Taxable value')} v={b.taxablePaise} />
        {b.taxBreakup.map((r) => <div key={r.gstBp} className="space-y-1"><Row l={`CGST ${r.gstBp / 200}%`} v={r.cgstPaise} /><Row l={`SGST ${r.gstBp / 200}%`} v={r.sgstPaise} /></div>)}{b.roundOffPaise !== 0 && <Row l={t('Round off')} v={b.roundOffPaise} />}<Row l={t('Total')} v={b.totalPaise} strong />{b.paidPaise > 0 && b.paidPaise < b.totalPaise && <Row l={t('Still to pay')} v={b.totalPaise - b.paidPaise} />}</dl>
      {b.status !== 'ISSUED' && <p className={cx('mt-3 rounded-lg p-2 text-center font-bold', b.status === 'PAID' ? 'bg-mint text-leaf-dark' : 'bg-chilli-soft text-chilli')}>{t(b.status === 'PAID' ? 'Paid' : b.status === 'REFUNDED' ? 'Refunded' : 'Cancelled')}</p>}
    </article>
  );
}

/** Staff side: make the bill, discount, split, take payment. */
export function BillPanel({ sessionId, billId, closed, hasOrders, before, reload }: { sessionId: string; billId?: string; closed: boolean; hasOrders: boolean; before: number; reload(): void }) {
  const t = useT();
  const me = useMe();
  const q = useApi<BillData>(billId ? `/bills/${billId}` : null, 'bill');
  const { busy, run } = useAction();
  const [pop, setPop] = useState<'discount' | 'split' | 'send' | null>(null);
  const [mode, setMode] = useState<'equal' | 'items'>('equal');
  const boss = me.role === 'owner' || me.role === 'manager';
  const go = async (path: string, body?: unknown, ok?: string) => { const r = await run(() => api(path, 'POST', body), ok); if (r) { setPop(null); reload(); q.reload(); } };
  const b = q.data?.bill;
  if (!billId || !b) return hasOrders && !closed ? <div className="space-y-3"><p className="flex justify-between text-lg font-semibold"><span>{t('Total before tax')}</span><span className="num">{formatPaise(before)}</span></p><Button size="lg" className="w-full" busy={busy} onClick={() => go(`/sessions/${sessionId}/bill`)}>{t('Make the bill')}</Button></div> : null;
  const parts = b.payments.filter((p) => p.method === 'split' || p.label);
  return (
    <div className="space-y-3">
      <Invoice d={q.data!} />
      {b.status === 'ISSUED' && <>
        {parts.length > 1 ? <ul className="divide-y divide-line rounded-xl border border-line px-4">{parts.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 flex-1">{p.label}<span className="num block font-semibold">{formatPaise(p.amountPaise)}</span></span>{p.status === 'SUCCESS' ? <strong className="text-leaf">{t('Paid')}</strong> : <span className="flex gap-1"><Button size="sm" onClick={() => go(`/payments/${p.id}/collect`, { method: 'cash' }, t('Payment recorded'))}>{t('Cash')}</Button><Button size="sm" tone="plain" onClick={() => go(`/payments/${p.id}/collect`, { method: 'card' }, t('Payment recorded'))}>{t('Card')}</Button><a className="inline-flex min-h-9 items-center px-2 font-semibold text-leaf underline" target="_blank" href={`/pay/${p.token}`}>UPI</a>{q.data!.payMode === 'direct' && <Button size="sm" tone="plain" onClick={() => go(`/payments/${p.id}/collect`, { method: 'upi' }, t('Payment recorded'))}>{t('UPI money received')}</Button>}</span>}</li>)}</ul>
          : <div className="grid grid-cols-3 gap-2"><Button size="lg" busy={busy} onClick={() => go(`/bills/${b.id}/pay`, { method: 'cash' }, t('Paid in cash. Table closed.'))}>{t('Cash')}</Button><Button size="lg" busy={busy} onClick={() => go(`/bills/${b.id}/pay`, { method: 'card' }, t('Paid by card. Table closed.'))}>{t('Card')}</Button>
            <Button size="lg" busy={busy} disabled={!q.data!.canPayOnline} onClick={async () => { const w = window.open('', '_blank'); const r = await run(() => api<{ token: string; payUrl: string }>(`/bills/${b.id}/upi`, 'POST')); if (r && w) w.location.href = r.payUrl; else w?.close(); }}>UPI</Button></div>}
        {q.data!.payMode === 'direct' && parts.length <= 1 && q.data!.canPayOnline && <Button className="w-full" tone="plain" busy={busy} onClick={() => go(`/bills/${b.id}/pay`, { method: 'upi' }, t('Paid by UPI. Table closed.'))}>{t('UPI money received')}</Button>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" tone="plain" onClick={() => setPop('discount')}>{t('Discount or coupon')}</Button><Button size="sm" tone="plain" onClick={() => setPop('split')}>{t('Split bill')}</Button>
          {b.serviceChargePaise > 0 && <Button size="sm" tone="plain" onClick={() => go(`/sessions/${sessionId}/bill`, { serviceCharge: false }, t('Service charge removed'))}>{t('Remove service charge')}</Button>}
        </div></>}
      <div className="flex flex-wrap gap-2">{q.data!.whatsapp && <Button size="sm" tone="plain" onClick={() => setPop('send')}>{t('Send on WhatsApp')}</Button>}<a className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-sm font-semibold hover:bg-mint" target="_blank" href={fileUrl(`/bills/${b.id}/print.pdf`)}>{t('Print')}</a></div>
      {pop === 'discount' && <Modal title={t('Discount or coupon')} onClose={() => setPop(null)}>
        <form className="space-y-4" onSubmit={(e) => { const f = formData(e); void go(`/sessions/${sessionId}/bill`, { ...(f.value ? { discount: { kind: f.kind, value: f.kind === 'percent' ? Math.round(+f.value * 100) : rupees(f.value), reason: f.reason } } : {}), ...(f.coupon ? { couponCode: f.coupon } : {}), ...(f.pin ? { pin: f.pin } : {}) }, t('Bill updated')); }}>
          <div className="grid grid-cols-2 gap-3"><Select label={t('Type')} name="kind"><option value="percent">{t('Percent')}</option><option value="flat">{t('Rupees')}</option></Select><Input label={t('Amount')} name="value" type="number" min={0} step="0.01" /></div>
          <Input label={t('Reason')} name="reason" hint={t('Needed for a discount. Saved in the audit log.')} /><Input label={t('Coupon code')} name="coupon" autoCapitalize="characters" />{!boss && <Input label={t('Manager PIN')} name="pin" type="password" inputMode="numeric" autoComplete="off" hint={t('Only for discounts above the limit')} />}
          <Button type="submit" busy={busy}>{t('Update bill')}</Button></form></Modal>}
      {pop === 'split' && <Modal title={t('Split bill')} onClose={() => setPop(null)}>
        <form className="space-y-4" onSubmit={(e) => { const f = formData(e); if (mode === 'equal') return void go(`/bills/${b.id}/split`, { mode, ways: +f.ways }); const g = new Map<string, string[]>(); b.lines.forEach((l) => g.set(f[l.id], [...(g.get(f[l.id]) ?? []), l.id])); void go(`/bills/${b.id}/split`, { mode, groups: [...g.values()] }); }}>
          <Select label={t('How to split')} value={mode} onChange={(e) => setMode(e.target.value as 'equal')}><option value="equal">{t('Equally')}</option><option value="items">{t('By item')}</option></Select>
          {mode === 'equal' ? <Input label={t('Number of people')} name="ways" type="number" min={2} max={20} defaultValue={2} /> : b.lines.map((l) => <Select key={l.id} label={`${l.name}, ${formatPaise(l.amountPaise)}`} name={l.id}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{t('Person {n}', { n })}</option>)}</Select>)}
          <Button type="submit" busy={busy}>{t('Split')}</Button></form></Modal>}
      {pop === 'send' && <Modal title={t('Send on WhatsApp')} onClose={() => setPop(null)}><form className="space-y-4" onSubmit={(e) => void go(`/bills/${b.id}/send`, formData(e), t('Bill sent'))}><Input label={t('Customer’s mobile number')} name="phone" type="tel" required /><Button type="submit" busy={busy}>{t('Send')}</Button></form></Modal>}
    </div>
  );
}

/** Diner side, inside the table page. */
export function DinerBill() {
  const t = useT();
  const q = useApi<BillData>('/c/bill', 'bill order');
  const { busy, run } = useAction();
  const b = q.data?.bill;
  if (!q.data) return null;
  if (!b) return <Button className="w-full" tone="plain" busy={busy} onClick={async () => { await run(() => api('/c/bill', 'POST')); q.reload(); }}>{t('View bill')}</Button>;
  const shares = b.payments.filter((p) => p.label);
  return (
    <div className="space-y-3"><Invoice d={q.data} />
      {b.status === 'ISSUED' && shares.length > 1 && <ul className="divide-y divide-line rounded-xl border border-line bg-white px-4">{shares.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="block">{p.label}</span><strong className="num">{formatPaise(p.amountPaise)}</strong></span>{p.status === 'SUCCESS' ? <strong className="text-leaf">{t('Paid')}</strong> : <a className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-leaf px-4 font-semibold text-white" href={`/pay/${p.token}`}>{t('Pay with UPI')}</a>}</li>)}</ul>}
      {b.status === 'ISSUED' && shares.length <= 1 && !q.data.canPayOnline && <p className="text-center text-muted">{t('Please pay your waiter.')}</p>}
      {b.status === 'ISSUED' && shares.length <= 1 && q.data.canPayOnline && <><Button size="lg" className="w-full" busy={busy} onClick={async () => { const r = await run(() => api<{ payUrl: string }>('/c/bill/pay', 'POST')); if (r) location.href = r.payUrl; }}>{t('Pay {x} with UPI', { x: formatPaise(b.totalPaise - b.paidPaise) })}</Button><p className="text-center text-sm text-muted">{t('Paying by cash or card? Your waiter will take it at the table.')}</p></>}
      {q.data.feedbackUrl && <a href={q.data.feedbackUrl} className="flex min-h-14 items-center justify-center rounded-lg bg-turmeric text-lg font-semibold">{t('Rate your meal')}</a>}
      {q.data.whatsapp && <form className="space-y-3 rounded-xl border border-line bg-white p-4" onSubmit={async (e) => { const f = formData(e); await run(() => api('/c/bill/whatsapp', 'POST', { phone: f.phone, marketing: !!f.marketing }), t('Bill sent on WhatsApp')); }}>
        <Input label={t('Send this bill to WhatsApp')} name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="98480 22338" /><Check name="marketing" label={t('Also send me offers from this restaurant. I can reply STOP any time.')} /><Button type="submit" tone="plain" busy={busy}>{t('Send bill')}</Button></form>}
    </div>
  );
}
