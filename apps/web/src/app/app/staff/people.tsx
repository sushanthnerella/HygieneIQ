'use client';
import { useState } from 'react';
import { Badge, Button, Check, Empty, Input, Load, Modal, Select, Table, formData, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise, rupees } from '@/lib/money';

export interface StaffRow { id: string; name: string; role: string; phone: string; joiningDate: string; leftOn: string; salaryType: string; salaryPaise: number; allowancePaise: number; isFoodHandler: boolean; active: boolean; hasBankDetails: boolean }

export function StaffPeople() {
  const t = useT();
  const me = useMe();
  const q = useApi<{ staff: StaffRow[] }>('/staff', 'staff');
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<StaffRow | 'new' | null>(null);
  const [code, setCode] = useState<{ code: string; name: string } | null>(null);
  const [left, setLeft] = useState(false);
  const e0 = edit && edit !== 'new' ? edit : undefined;
  const roles = me.role === 'owner' ? ['waiter', 'kitchen', 'cashier', 'manager', 'consultant'] : ['waiter', 'kitchen', 'cashier', 'consultant'];
  return (
    <>
      <div className="mb-3 flex justify-end"><Button onClick={() => setEdit('new')}>{t('Add staff member')}</Button></div>
      <Load q={q}>{(d) => d.staff.length ? (
        <div className="rounded-xl border border-line bg-white p-4"><Table head={[t('Name'), t('Role'), t('Phone'), t('Pay'), '']}>
          {d.staff.map((s) => <tr key={s.id} className={s.active ? '' : 'text-muted'}>
            <td className="font-medium">{s.name} {!s.active && <Badge>{t('Left')}</Badge>}</td><td>{t(s.role)}</td><td>{s.phone}</td>
            <td>{s.salaryPaise ? `${formatPaise(s.salaryPaise)} / ${t(s.salaryType === 'monthly' ? 'month' : s.salaryType === 'daily' ? 'day' : 'hour')}` : '–'}</td>
            <td className="text-right whitespace-nowrap">
              {s.active && <Button size="sm" tone="ghost" aria-label={`${t('Login code')}: ${s.name}`} onClick={async () => { const r = await run(() => api<{ code: string }>(`/staff/${s.id}/login-code`, 'POST')); if (r) setCode({ code: r.code, name: s.name }); }}>{t('Login code')}</Button>}
              <Button size="sm" tone="plain" aria-label={`${t('Edit')}: ${s.name}`} onClick={() => { setLeft(!s.active); setEdit(s); }}>{t('Edit')}</Button>
            </td></tr>)}
        </Table></div>
      ) : <Empty>{t('Add your waiters and kitchen staff so orders can reach them.')}</Empty>}</Load>
      {code && <Modal title={t('Login code for {name}', { name: code.name })} onClose={() => setCode(null)}><p className="num text-center text-5xl font-bold tracking-widest">{code.code}</p><p className="mt-3 text-center text-muted">{t('Valid for 10 minutes. They enter their mobile number, then this code.')}</p></Modal>}
      {edit && <Modal title={e0?.name ?? t('Add staff member')} onClose={() => setEdit(null)}>
        <form className="space-y-4" onSubmit={async (e) => {
          const f = formData(e);
          const b = {
            name: f.name, role: f.role, joiningDate: f.joiningDate, salaryType: f.salaryType, salaryPaise: rupees(f.salary || 0), allowancePaise: rupees(f.allowance || 0), isFoodHandler: !!f.isFoodHandler,
            ...(f.pin ? { pin: f.pin } : {}), ...(f.bankDetails ? { bankDetails: f.bankDetails } : {}), ...(e0 ? { active: !left, ...(left && f.leftOn ? { leftOn: f.leftOn } : {}) } : { phone: f.phone }),
          };
          if (await run(() => api(e0 ? `/staff/${e0.id}` : '/staff', e0 ? 'PATCH' : 'POST', b), t('Saved'))) { setEdit(null); q.reload(); }
        }}>
          <Input label={t('Name')} name="name" required defaultValue={e0?.name} autoFocus />
          {!e0 && <Input label={t('Mobile number')} name="phone" type="tel" required hint={t('They sign in with this number')} />}
          <div className="grid grid-cols-2 gap-4">
            <Select label={t('Role')} name="role" defaultValue={e0?.role ?? 'waiter'}>{(e0 && !roles.includes(e0.role) ? [e0.role, ...roles] : roles).map((r) => <option key={r} value={r}>{t(r)}</option>)}</Select>
            <Input label={t('Joining date')} name="joiningDate" type="date" defaultValue={e0?.joiningDate} />
            <Select label={t('Paid by')} name="salaryType" defaultValue={e0?.salaryType}><option value="monthly">{t('month')}</option><option value="daily">{t('day')}</option><option value="hourly">{t('hour')}</option></Select>
            <Input label={t('Pay (₹)')} name="salary" type="number" min={0} defaultValue={e0 ? e0.salaryPaise / 100 : ''} />
            <Input label={t('Monthly allowance (₹)')} name="allowance" type="number" min={0} defaultValue={e0 ? e0.allowancePaise / 100 : ''} />
            <Input label={t('Manager PIN')} name="pin" inputMode="numeric" pattern="\d{4,6}" autoComplete="off" hint={t('4 to 6 digits. Managers use it to approve voids.')} />
          </div>
          <Input label={t('Bank or UPI details')} name="bankDetails" autoComplete="off" placeholder={e0?.hasBankDetails ? t('Saved. Type to replace.') : ''} hint={t('Stored encrypted')} />
          <Check name="isFoodHandler" defaultChecked={e0?.isFoodHandler} label={t('Handles food (needs medical and FoSTaC certificates)')} />
          {e0 && <Check name="active" checked={!left} onChange={(ev) => setLeft(!ev.currentTarget.checked)} label={t('Works here now')} />}
          {e0 && left && <Input label={t('Last working day')} name="leftOn" type="date" defaultValue={e0.leftOn} hint={t('Their last salary is worked out up to this day. Leave empty for today.')} />}
          <div className="flex justify-end gap-2"><Button tone="plain" onClick={() => setEdit(null)}>{t('Cancel')}</Button><Button type="submit" busy={busy}>{t('Save')}</Button></div>
        </form></Modal>}
    </>
  );
}
