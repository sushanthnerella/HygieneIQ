'use client';
import { useState } from 'react';
import { Button, Card, Check, Input, Load, PageHead, formData, useAction } from '@/components/ui';
import { RecoveryCode } from '@/components/recovery';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe, useReloadMe } from '@/lib/me';
import { rupees } from '@/lib/money';

interface S {
  name: string; address: string; city: string; state: string; stateCode: string; phone: string; gstin: string; fssaiNo: string; upiVpa: string; googleReviewUrl: string;
  settings: { defaultGstBp: number; serviceChargeBp: number; discountApprovalBp: number; ackTimeoutSec: number; callAlerts: boolean; kdsSlaMin: number; seatedNoOrderMin: number; needsCleaningAlertMin: number; vacateSeconds: number; expiryAlertDays: number; evidenceRetentionDays: number; attendanceLanOnly: boolean; printerHost: string; dayStartMin: number; openMin: number; closeMin: number;
    payroll: { overtimeMultiplier: number; pf: { enabled: boolean; bp: number }; esi: { enabled: boolean; bp: number }; pt: { enabled: boolean; paise: number } } };
}
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const mins = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

export default function SettingsPage() {
  const t = useT();
  const me = useMe();
  const reloadMe = useReloadMe();
  const q = useApi<S>('/outlet/settings');
  const { busy, run } = useAction();
  const [code, setCode] = useState('');
  const save = (body: unknown) => run(async () => { await api('/outlet/settings', 'PATCH', body); q.reload(); reloadMe(); }, t('Settings saved'));
  return (
    <><PageHead title={t('Settings')} />
      <Load q={q}>{(d) => { const s = d.settings; const num = (name: string, label: string, v: number, extra: object = {}) => <Input label={label} name={name} type="number" min={0} step="any" required defaultValue={v} {...extra} />; return (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Card title={t('Restaurant details')}><form className="space-y-4" onSubmit={(e) => save(formData(e))}>
            <Input label={t('Restaurant name')} name="name" required defaultValue={d.name} /><Input label={t('Address')} name="address" defaultValue={d.address} />
            <div className="grid grid-cols-3 gap-3"><Input label={t('City')} name="city" defaultValue={d.city} /><Input label={t('State')} name="state" defaultValue={d.state} /><Input label={t('State code')} name="stateCode" defaultValue={d.stateCode} /></div>
            <div className="grid grid-cols-2 gap-3"><Input label={t('Phone')} name="phone" defaultValue={d.phone} /><Input label="GSTIN" name="gstin" defaultValue={d.gstin} /><Input label={t('FSSAI number')} name="fssaiNo" defaultValue={d.fssaiNo} /><Input label={t('UPI ID for payments')} name="upiVpa" defaultValue={d.upiVpa} /></div>
            <Input label={t('Google review link')} name="googleReviewUrl" type="url" defaultValue={d.googleReviewUrl} hint={t('Every customer sees this link after rating, whatever they rated.')} />
            <Button type="submit" busy={busy}>{t('Save')}</Button>
          </form></Card>
          <Card title={t('Billing')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void save({ settings: { defaultGstBp: Math.round(+f.gst * 100), serviceChargeBp: Math.round(+f.sc * 100), discountApprovalBp: Math.round(+f.da * 100) } }); }}>
            {num('gst', t('GST % for new dishes'), s.defaultGstBp / 100)}{num('sc', t('Service charge %'), s.serviceChargeBp / 100, { hint: t('Shown separately on the bill. Customers can ask to remove it.') })}{num('da', t('Discounts above this % need a manager PIN'), s.discountApprovalBp / 100)}
            <p className="rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{t('Tax rates are placeholders until your CA confirms them.')}</p><Button type="submit" busy={busy}>{t('Save')}</Button>
          </form></Card>
          <Card title={t('Service')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void save({ settings: { ackTimeoutSec: +f.ack, kdsSlaMin: +f.kds, seatedNoOrderMin: +f.seated, needsCleaningAlertMin: +f.clean, callAlerts: !!f.calls, openMin: mins(f.open), closeMin: mins(f.close) || 1440, dayStartMin: mins(f.dayStart) } }); }}>
            <div className="grid grid-cols-2 gap-3"><Input label={t('Opens at')} name="open" type="time" defaultValue={hhmm(s.openMin)} /><Input label={t('Closes at')} name="close" type="time" defaultValue={hhmm(s.closeMin)} /></div>
            <Input label={t('A new working day starts at')} name="dayStart" type="time" min="00:00" max="10:00" required defaultValue={hhmm(s.dayStartMin)} hint={t('Shifts, checklists and the till after midnight count for the evening before, until this time.')} />
            {num('ack', t('Seconds a waiter has to accept an alert'), s.ackTimeoutSec, { min: 3 })}{num('kds', t('Minutes before a kitchen ticket is late'), s.kdsSlaMin, { min: 1 })}{num('seated', t('Minutes seated without an order before an alert'), s.seatedNoOrderMin, { min: 1 })}{num('clean', t('Minutes a table can wait for cleaning'), s.needsCleaningAlertMin, { min: 1 })}
            <Check name="calls" defaultChecked={s.callAlerts} label={t('Also phone the waiter for new orders')} /><Button type="submit" busy={busy}>{t('Save')}</Button>
          </form></Card>
          <Card title={t('Stock, cameras and attendance')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void save({ settings: { expiryAlertDays: +f.exp, evidenceRetentionDays: +f.ret, vacateSeconds: +f.vac, ...(me.mode === 'onprem' ? { attendanceLanOnly: !!f.lan, printerHost: f.printer } : {}) } }); }}>
            {num('exp', t('Days before expiry to warn'), s.expiryAlertDays, { min: 1 })}{num('ret', t('Days to keep camera evidence'), s.evidenceRetentionDays, { min: 1 })}{num('vac', t('Seconds a table must be empty before it counts as vacated'), s.vacateSeconds, { min: 5 })}
            {me.mode === 'onprem' && <Input label={t('Kitchen printer address')} name="printer" defaultValue={s.printerHost} placeholder="192.168.1.50" hint={t('80 mm ESC/POS network printer. Leave empty to use only the kitchen screen.')} />}
            {me.mode === 'onprem' && <Check name="lan" defaultChecked={s.attendanceLanOnly} label={t('Staff can check in only from the restaurant network')} />}<Button type="submit" busy={busy}>{t('Save')}</Button>
          </form></Card>
          <Card title={t('Payroll deductions')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void save({ settings: { payroll: { overtimeMultiplier: +f.ot, pf: { enabled: !!f.pfOn, bp: Math.round(+f.pf * 100) }, esi: { enabled: !!f.esiOn, bp: Math.round(+f.esi * 100) }, pt: { enabled: !!f.ptOn, paise: rupees(f.pt) } } } }); }}>
            {num('ot', t('Overtime pay multiplier'), s.payroll.overtimeMultiplier, { min: 1 })}
            {([['pf', 'PF %', s.payroll.pf.enabled, s.payroll.pf.bp / 100], ['esi', 'ESI %', s.payroll.esi.enabled, s.payroll.esi.bp / 100], ['pt', t('Professional tax (₹ a month)'), s.payroll.pt.enabled, s.payroll.pt.paise / 100]] as const).map(([k, l, on, v]) => <div key={k} className="grid grid-cols-[1fr_auto] items-end gap-3">{num(k, l, v)}<Check name={`${k}On`} defaultChecked={on} label={t('Deduct')} /></div>)}
            <p className="rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{t('These are off by default. Turn them on only after your CA confirms the rates.')}</p><Button type="submit" busy={busy}>{t('Save')}</Button>
          </form></Card>
          <Card title={t('Your login')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void run(() => api('/me', 'PATCH', { email: f.email, ...(f.password ? { password: f.password } : {}) }), t('Login updated')).then(reloadMe); }}>
            <Input label={t('Email')} name="email" type="email" required defaultValue={me.user.email ?? ''} /><Input label={t('New password')} name="password" type="password" autoComplete="new-password" minLength={10} hint={t('At least 10 characters')} /><Button type="submit" busy={busy}>{t('Save')}</Button>
          </form>{me.user.hasPassword && <div className="mt-5 border-t border-line pt-4">{code ? <RecoveryCode code={code} done={() => { setCode(''); reloadMe(); }} label={t('Done')} /> : <><p className="mb-3 text-muted">{me.user.hasRecovery ? t('You have a recovery code. Making a new one stops the old one.') : t('Without a recovery code you cannot get back in if you forget your password.')}</p><Button tone="plain" busy={busy} onClick={async () => { const r = await run(() => api<{ recoveryCode: string }>('/me/recovery-code', 'POST')); if (r) setCode(r.recoveryCode); }}>{me.user.hasRecovery ? t('Make a new recovery code') : t('Get a recovery code')}</Button></>}</div>}</Card>
        </div>); }}</Load></>
  );
}
