'use client';
import { useState } from 'react';
import { Badge, Button, Card, Input, Load, Modal, PageHead, Select, btn, formData, useAction } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe, useReloadMe } from '@/lib/me';

interface TableRow { id: string; number: number; seats: number; areaId: string; qrUrl: string }
interface TablesData { areas: { id: string; name: string }[]; tables: TableRow[] }

/** First-run wizard: details, then rooms and tables. Three short steps, nothing optional is required. */
function Wizard({ done, phone }: { done(): void; phone: string }) {
  const t = useT();
  const me = useMe();
  const { busy, run } = useAction();
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Record<string, string>>({ name: me.outlet?.name ?? '', phone });
  const [areas, setAreas] = useState([{ name: 'Main Hall', tables: 8, seats: 4 }]);
  const upd = (i: number, k: string, v: string | number) => setAreas(areas.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
  return (
    <Card className="max-w-2xl">
      <ol className="mb-5 flex flex-wrap gap-2 text-sm">{[t('Restaurant'), t('Registrations'), t('Rooms and tables')].map((x, i) => <li key={x} aria-current={i === step ? 'step' : undefined}><Badge tone={i === step ? 'green' : 'grey'}>{i + 1}. {x}</Badge></li>)}</ol>
      <form className="space-y-4" onSubmit={async (e) => {
        const f = formData(e);
        const next = { ...d, ...f };
        setD(next);
        if (step < 2) return setStep(step + 1);
        const r = await run(() => api('/outlet/setup', 'POST', { ...Object.fromEntries(['name', 'address', 'city', 'state', 'stateCode', 'phone', 'gstin', 'fssaiNo', 'upiVpa'].map((k) => [k, next[k] ?? ''])), areas }), t('Restaurant is ready'));
        if (r) done();
      }}>
        {step === 0 && <div key="0" className="space-y-4">
          <Input label={t('Restaurant name')} name="name" required defaultValue={d.name} autoFocus />
          <Input label={t('Address')} name="address" defaultValue={d.address} hint={t('Printed on every bill')} />
          <div className="grid gap-4 sm:grid-cols-3"><Input label={t('City')} name="city" defaultValue={d.city} /><Input label={t('State')} name="state" defaultValue={d.state} /><Input label={t('State code')} name="stateCode" defaultValue={d.stateCode} placeholder="36" /></div>
          <Input label={t('Phone')} name="phone" type="tel" defaultValue={d.phone} />
        </div>}
        {step === 1 && <div key="1" className="space-y-4">
          <Input label="GSTIN" name="gstin" defaultValue={d.gstin} placeholder="36ABCDE1234F1Z5" hint={t('Leave empty if you are not registered')} />
          <Input label={t('FSSAI number')} name="fssaiNo" defaultValue={d.fssaiNo} inputMode="numeric" placeholder="12345678901234" />
          <Input label={t('UPI ID for payments')} name="upiVpa" defaultValue={d.upiVpa} placeholder="restaurant@upi" />
          <p className="text-sm text-muted">{t('GST starts at 5% as a placeholder. Ask your CA to confirm the rate, then change it in Settings.')}</p>
        </div>}
        {step === 2 && <div key="2" className="space-y-3">
          {areas.map((a, i) => <div key={i} className="grid grid-cols-[1fr_5rem_5rem] gap-3">
            <Input label={t('Area')} required value={a.name} onChange={(e) => upd(i, 'name', e.target.value)} />
            <Input label={t('Tables')} type="number" min={0} max={100} value={a.tables} onChange={(e) => upd(i, 'tables', +e.target.value)} />
            <Input label={t('Seats')} type="number" min={1} max={30} value={a.seats} onChange={(e) => upd(i, 'seats', +e.target.value)} />
          </div>)}
          <Button tone="ghost" size="sm" onClick={() => setAreas([...areas, { name: '', tables: 4, seats: 4 }])}>{t('Add another area')}</Button>
        </div>}
        <div className="flex justify-between gap-3 pt-2">
          <Button tone="plain" disabled={!step} onClick={() => setStep(step - 1)}>{t('Back')}</Button>
          <Button type="submit" busy={busy}>{step < 2 ? t('Next') : t('Create tables and QR codes')}</Button>
        </div>
      </form>
    </Card>
  );
}

function Tables() {
  const t = useT();
  const q = useApi<TablesData>('/tables', 'table');
  const { run } = useAction();
  const [qr, setQr] = useState<TableRow | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  return (
    <>
      <PageHead title={t('Tables and QR codes')} sub={t('Print the sheet once and stick a code on each table. If a code is misused, replace it and the old print stops working.')}>
        <a className={btn()} href={fileUrl('/tables/qr.pdf')} target="_blank">{t('Print QR sheet')}</a>
        <Button tone="plain" onClick={async () => { const n = prompt(t('Name of the new area')); if (n) { await run(() => api('/areas', 'POST', { name: n })); q.reload(); } }}>{t('Add area')}</Button>
      </PageHead>
      <Load q={q}>{(d) => <div className="space-y-6">{d.areas.map((a) => (
        <Card key={a.id} title={a.name} action={<Button size="sm" tone="ghost" onClick={() => setAdding(a.id)}>{t('Add table')}</Button>}>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
            {d.tables.filter((x) => x.areaId === a.id).map((x) => <li key={x.id}><button type="button" onClick={() => setQr(x)} className="w-full rounded-lg border border-line p-3 text-left hover:border-leaf hover:bg-mint">
              <span className="block text-lg font-bold">{t('Table {n}', { n: x.number })}</span><span className="text-sm text-muted">{t('{n} seats', { n: x.seats })}</span></button></li>)}
          </ul>
        </Card>
      ))}</div>}</Load>
      {adding && <Modal title={t('Add table')} onClose={() => setAdding(null)}>
        <form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/tables', 'POST', { areaId: adding, seats: +f.seats, ...(f.number ? { number: +f.number } : {}) }), t('Table added'))) setAdding(null); }}>
          <Input label={t('Table number')} name="number" type="number" min={1} hint={t('Leave empty for the next free number')} /><Input label={t('Seats')} name="seats" type="number" min={1} max={30} defaultValue={4} />
          <Button type="submit">{t('Add table')}</Button>
        </form></Modal>}
      {qr && <Modal title={t('Table {n}', { n: qr.number })} onClose={() => setQr(null)}>
        <img src={fileUrl(`/tables/${qr.id}/qr.png`)} alt={t('QR code for table {n}', { n: qr.number })} className="mx-auto size-56" />
        <p className="mt-2 text-center"><a className="font-medium text-leaf underline" href={qr.qrUrl} target="_blank">{t('Open the customer menu')}</a></p>
        <Select label={t('Area')} value={qr.areaId} className="mb-4" onChange={async (e) => { await run(() => api(`/tables/${qr.id}`, 'PATCH', { areaId: e.target.value })); setQr(null); }}>{q.data?.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
        <div className="flex flex-wrap gap-2">
          <Button tone="plain" onClick={async () => { if (confirm(t('The printed code for this table will stop working. Continue?'))) { await run(() => api(`/tables/${qr.id}/rotate-qr`, 'POST'), t('New QR code created. Print it again.')); setQr(null); q.reload(); } }}>{t('Replace QR code')}</Button>
          <Button tone="plain" onClick={async () => { if (confirm(t('Remove this table?'))) { await run(() => api(`/tables/${qr.id}`, 'PATCH', { active: false }), t('Table removed')); setQr(null); } }}>{t('Remove table')}</Button>
        </div>
      </Modal>}
    </>
  );
}
export default function SetupPage() {
  const t = useT();
  const me = useMe();
  const reload = useReloadMe();
  const saved = useApi<{ phone: string }>(me.outlet?.setupComplete ? null : '/outlet/settings');
  if (me.outlet?.setupComplete) return <Tables />;
  return <><PageHead title={t('Set up your restaurant')} sub={t('Three short steps. You can change everything later.')} /><Load q={saved}>{(d) => <Wizard done={reload} phone={d.phone} />}</Load></>;
}
