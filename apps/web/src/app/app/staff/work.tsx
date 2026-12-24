'use client';
import { useState } from 'react';
import { Badge, Button, Card, Empty, Input, Load, Modal, Select, Table, cx, formData, useAction } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatPaise, rupees } from '@/lib/money';
import { daysInMonth, formatDay, minutesToClock } from '@/lib/time';
import type { StaffRow } from './people';

const mins = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
interface ShiftsData { day: string; shifts: { id: string; name: string; startMin: number; endMin: number }[]; roster: { staffId: string; shiftId: string }[]; attendance: { staffId: string; checkInAt: string | null; checkOutAt: string | null }[] }
export function Shifts() {
  const t = useT();
  const [day, setDay] = useState('');
  const q = useApi<ShiftsData>(`/shifts${day ? `?day=${day}` : ''}`, 'staff clock');
  const people = useApi<{ staff: StaffRow[] }>('/staff', 'staff');
  const tables = useApi<{ tables: { id: string; number: number }[] }>('/tables', 'table');
  const sections = useApi<{ sections: { staffId: string; tableId: string }[] }>('/sections', 'staff');
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<Record<string, boolean> | null>(null);
  const [add, setAdd] = useState(false);
  const active = people.data?.staff.filter((s) => s.active) ?? [];
  return <Load q={q}>{(d) => { const on = (s: string, h: string) => draft?.[`${s}|${h}`] ?? d.roster.some((r) => r.staffId === s && r.shiftId === h); const save = (repeatDays: number) => run(async () => { await api('/shifts/roster', 'PUT', { dayKey: d.day, repeatDays, entries: active.flatMap((s) => d.shifts.filter((h) => on(s.id, h.id)).map((h) => ({ staffId: s.id, shiftId: h.id }))) }); setDraft(null); q.reload(); }, t('Roster saved')); return (
    <div className="space-y-5">
      <Card title={t('Roster')} action={<div className="flex flex-wrap items-end gap-2"><Input label={t('Day')} type="date" value={d.day} onChange={(e) => { setDraft(null); setDay(e.target.value); }} /><Button tone="plain" onClick={() => setAdd(true)}>{t('Add shift')}</Button></div>}>
        {d.shifts.length ? <><Table head={[t('Name'), ...d.shifts.map((h) => `${h.name} (${minutesToClock(h.startMin)} – ${minutesToClock(h.endMin)})`), t('Now')]}>{active.map((s) => { const a = d.attendance.find((x) => x.staffId === s.id); return <tr key={s.id}><td className="font-medium">{s.name}<span className="block text-sm text-muted">{t(s.role)}</span></td>{d.shifts.map((h) => <td key={h.id}><input type="checkbox" className="size-6 accent-leaf" aria-label={`${s.name}: ${h.name}`} checked={on(s.id, h.id)} onChange={(e) => setDraft({ ...draft, [`${s.id}|${h.id}`]: e.target.checked })} /></td>)}<td>{a?.checkInAt && !a.checkOutAt ? <Badge tone="green">{t('Checked in')}</Badge> : <Badge>{t('Not in')}</Badge>}</td></tr>; })}</Table>
          <div className="mt-4 flex flex-wrap gap-2"><Button busy={busy} onClick={() => save(1)}>{t('Save this day')}</Button><Button tone="plain" busy={busy} onClick={() => save(7)}>{t('Save for 7 days')}</Button></div></> : <Empty>{t('Add your first shift, for example Evening, 4 PM to 11 PM.')}</Empty>}</Card>
      {tables.data && sections.data && <Card title={t('Waiter sections')}><p className="mb-3 text-muted">{t('Orders from a table ring its section’s waiter first. Only checked-in waiters get orders.')}</p>
        <ul className="space-y-4">{active.filter((s) => s.role === 'waiter').map((s) => { const mine = sections.data!.sections.filter((x) => x.staffId === s.id).map((x) => x.tableId); return <li key={s.id}><p className="mb-1 font-medium">{s.name}</p><div className="flex flex-wrap gap-1.5">{tables.data!.tables.map((x) => { const yes = mine.includes(x.id); return <button key={x.id} type="button" aria-pressed={yes} aria-label={`${s.name}: ${t('Table {n}', { n: x.number })}`} className={cx('num size-11 rounded-lg border font-semibold', yes ? 'border-leaf bg-leaf text-white' : 'border-line bg-white')} onClick={async () => { await run(() => api(`/staff/${s.id}/tables`, 'PUT', { tableIds: yes ? mine.filter((m) => m !== x.id) : [...mine, x.id] })); sections.reload(); }}>{x.number}</button>; })}</div></li>; })}</ul></Card>}
      {add && <Modal title={t('Add shift')} onClose={() => setAdd(false)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e), a = mins(f.from), b = mins(f.to); if (await run(() => api('/shifts', 'POST', { name: f.name, startMin: a, endMin: b <= a ? b + 1440 : b }), t('Shift added'))) { setAdd(false); q.reload(); } }}><Input label={t('Name')} name="name" required autoFocus /><div className="grid grid-cols-2 gap-3"><Input label={t('From')} name="from" type="time" required /><Input label={t('To')} name="to" type="time" required /></div><Button type="submit" busy={busy}>{t('Save')}</Button></form></Modal>}
    </div>); }}</Load>;
}

interface Att { month: string; days: number; today: string; staff: { id: string; name: string; role: string; hourly: boolean }[]; rows: { staffId: string; dayKey: string; status: string; overtimeMin: number; workedMin: number | null }[]; leaves: { staffId: string; fromDay: string; toDay: string; paid: boolean }[] }
const MARK: Record<string, [string, string]> = { present: ['P', 'bg-mint text-leaf-dark'], half: ['½', 'bg-turmeric-soft text-turmeric-ink'], absent: ['A', 'bg-chilli-soft text-chilli'], leave: ['L', 'bg-tide-soft text-tide'], unpaid: ['U', 'bg-plum-soft text-plum'] };
export function AttendanceGrid() {
  const t = useT();
  const [month, setMonth] = useState('');
  const q = useApi<Att>(`/attendance${month ? `?month=${month}` : ''}`, 'staff clock');
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<{ id: string; name: string; day: string; status: string; ot: number; hourly: boolean; worked: number | null } | null>(null);
  return <Load q={q}>{(d) => <Card title={t('Attendance')} action={<Input label={t('Month')} type="month" value={d.month} onChange={(e) => setMonth(e.target.value)} />}>
    <p className="mb-3 text-sm text-muted">{t('P present, ½ half day, A absent, L paid leave, U unpaid leave. Tap a day to change it. Blank days are treated as weekly offs.')}</p>
    <div className="overflow-x-auto"><table className="num border-separate border-spacing-0.5 text-sm"><thead><tr><th className="sticky left-0 bg-white pr-3 text-left font-medium text-muted">{t('Name')}</th>{Array.from({ length: d.days }, (_, i) => <th key={i} className="font-normal text-muted">{i + 1}</th>)}</tr></thead><tbody>{d.staff.map((s) => <tr key={s.id}><th scope="row" className="sticky left-0 bg-white pr-3 text-left font-medium whitespace-nowrap">{s.name}</th>{Array.from({ length: d.days }, (_, i) => { const day = `${d.month}-${String(i + 1).padStart(2, '0')}`, r = d.rows.find((x) => x.staffId === s.id && x.dayKey === day), l = d.leaves.find((x) => x.staffId === s.id && x.fromDay <= day && x.toDay >= day), k = l ? (l.paid ? 'leave' : 'unpaid') : r?.status; return <td key={i}><button type="button" disabled={day > d.today} aria-label={`${s.name}, ${formatDay(day)}: ${k ? t(k) : t('no record')}`} className={cx('size-8 rounded font-semibold disabled:opacity-40', k ? MARK[k][1] : 'bg-page')} onClick={() => setEdit({ id: s.id, name: s.name, day, status: r?.status ?? 'present', ot: r?.overtimeMin ?? 0, hourly: s.hourly, worked: r?.workedMin ?? null })}>{k ? MARK[k][0] : ''}</button></td>; })}</tr>)}</tbody></table></div>
    {edit && <Modal title={`${edit.name}, ${formatDay(edit.day)}`} onClose={() => setEdit(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/attendance', 'PUT', { staffId: edit.id, dayKey: edit.day, status: f.status, overtimeMin: Math.round(+f.ot * 60), ...(edit.hourly && f.hours ? { workedMin: Math.round(+f.hours * 60) } : {}) }), t('Saved'))) { setEdit(null); q.reload(); } }}><Select label={t('Status')} name="status" defaultValue={edit.status}><option value="present">{t('present')}</option><option value="half">{t('half')}</option><option value="absent">{t('absent')}</option></Select>{edit.hourly && <Input label={t('Hours worked')} name="hours" type="number" min={0} max={24} step="any" defaultValue={edit.worked === null ? '' : +(edit.worked / 60).toFixed(2)} hint={t('Leave empty to use the check-in times, or 8 hours if there are none.')} />}<Input label={t('Overtime hours')} name="ot" type="number" min={0} max={16} step="any" defaultValue={+(edit.ot / 60).toFixed(2)} /><Button type="submit" busy={busy}>{t('Save')}</Button></form></Modal>}
  </Card>}</Load>;
}
interface LeaveData { requests: { id: string; staff: { name: string }; leaveType: { name: string; paid: boolean }; fromDay: string; toDay: string; days: number; reason: string; status: string }[] }
export const LEAVE_TONE = { pending: 'amber', approved: 'green', rejected: 'red' } as const;
export function LeaveInbox() {
  const t = useT();
  const q = useApi<LeaveData>('/leave', 'staff');
  const { run } = useAction();
  const decide = async (id: string, approve: boolean) => { await run(() => api(`/leave/${id}/decide`, 'POST', { approve }), approve ? t('Leave approved') : t('Leave rejected')); q.reload(); };
  return <Load q={q}>{(d) => d.requests.length ? <Card title={t('Leave requests')}><ul className="divide-y divide-line">{d.requests.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-medium">{r.staff.name}: {t(r.leaveType.name)}, {t('{n} days', { n: r.days })}</p><p className="text-sm text-muted">{formatDay(r.fromDay)} – {formatDay(r.toDay)}{r.reason && `. ${r.reason}`}</p></div>{r.status === 'pending' ? <span className="flex gap-2"><Button size="sm" aria-label={`${t('Approve')}: ${r.staff.name}`} onClick={() => decide(r.id, true)}>{t('Approve')}</Button><Button size="sm" tone="plain" aria-label={`${t('Reject')}: ${r.staff.name}`} onClick={() => decide(r.id, false)}>{t('Reject')}</Button></span> : <Badge tone={LEAVE_TONE[r.status as 'pending']}>{t(r.status)}</Badge>}</li>)}</ul></Card> : <Empty>{t('No leave requests. Staff ask from their own phones.')}</Empty>}</Load>;
}
interface Slip { id: string; staff: { name: string; role: string }; netPaise: number; breakdown: { payableDays: number; basePaise: number; overtimePaise: number; allowancePaise: number; advancePaise: number; noRecordDays: number; assumedHoursDays?: number; deductions: { label: string; paise: number }[] } }
interface Pay { month: string; today: string; runs: { id: string; month: string; status: string; payslips: Slip[] }[]; advances: { id: string; amountPaise: number; note: string; dayKey: string; staff: { name: string } }[] }
export function Payroll() {
  const t = useT();
  const me = useMe();
  const q = useApi<Pay>('/payroll', 'staff clock');
  const people = useApi<{ staff: StaffRow[] }>('/staff');
  const { busy, run } = useAction();
  const [month, setMonth] = useState('');
  const [adv, setAdv] = useState(false);
  return <Load q={q}>{(d) => <div className="space-y-5">
    <p className="rounded-lg bg-turmeric-soft p-3 text-turmeric-ink">{t('Payroll estimate. PF, ESI and professional tax are off unless you turn them on in Settings. Ask your CA to verify.')}</p>
    <Card title={t('Work out salaries')}><div className="flex flex-wrap items-end gap-3"><Input label={t('Month')} type="month" value={month || d.month} max={d.month} onChange={(e) => setMonth(e.target.value)} /><Button busy={busy} onClick={async () => { await run(() => api('/payroll', 'POST', { month: month || d.month }), t('Salaries worked out')); q.reload(); }}>{t('Work out')}</Button><Button tone="plain" onClick={() => setAdv(true)}>{t('Give an advance')}</Button></div>
      {d.advances.length > 0 && <p className="mt-3 text-sm text-muted">{t('Advances to recover')}: {d.advances.map((a) => `${a.staff.name} ${formatPaise(a.amountPaise)}`).join(', ')}</p>}</Card>
    {d.runs.map((r) => <Card key={r.id} title={<>{r.month} <Badge tone={r.status === 'final' ? 'green' : 'amber'}>{r.status === 'final' ? t('Final') : t('Draft')}</Badge></>} action={r.status === 'draft' && (d.today < `${r.month}-${daysInMonth(r.month)}` ? <span className="text-sm text-muted">{t('Can be made final on the last day of the month')}</span> : me.role === 'owner' ? <Button busy={busy} onClick={async () => { if (confirm(t('Make {m} final and send payslips on WhatsApp?', { m: r.month }))) { await run(() => api(`/payroll/${r.id}/finalise`, 'POST'), t('Payslips sent')); q.reload(); } }}>{t('Make final and send payslips')}</Button> : <span className="text-sm text-muted">{t('The owner makes it final')}</span>)}>
      <Table right={[1, 2, 3, 4, 5]} head={[t('Name'), t('Payable days'), t('Salary'), t('Overtime'), t('Deductions'), t('Net pay'), '']}>{r.payslips.map((p) => <tr key={p.id}><td className="font-medium">{p.staff.name}{p.breakdown.noRecordDays > 0 && r.status === 'draft' && <span className="block text-sm font-normal text-turmeric-ink">{t('{n} days without a record', { n: p.breakdown.noRecordDays })}</span>}{!!p.breakdown.assumedHoursDays && r.status === 'draft' && <span className="block text-sm font-normal text-turmeric-ink">{t('{n} days counted as 8 hours, no times recorded', { n: p.breakdown.assumedHoursDays })}</span>}</td><td className="text-right">{p.breakdown.payableDays}</td><td className="text-right">{formatPaise(p.breakdown.basePaise + p.breakdown.allowancePaise)}</td><td className="text-right">{formatPaise(p.breakdown.overtimePaise)}</td><td className="text-right">{formatPaise(p.breakdown.advancePaise + p.breakdown.deductions.reduce((s, x) => s + x.paise, 0))}</td><td className="text-right font-semibold">{formatPaise(p.netPaise)}</td><td className="text-right"><a className="font-semibold text-leaf underline" target="_blank" href={fileUrl(`/payslips/${p.id}.pdf`)}>{t('Payslip')}</a></td></tr>)}</Table></Card>)}
    {adv && <Modal title={t('Give an advance')} onClose={() => setAdv(false)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/advances', 'POST', { staffId: f.staffId, amountPaise: rupees(f.amount), note: f.note }), t('Advance recorded'))) { setAdv(false); q.reload(); } }}><Select label={t('Staff member')} name="staffId">{people.data?.staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select><Input label={t('Amount (₹)')} name="amount" type="number" min={1} required /><Input label={t('Note')} name="note" /><Button type="submit" busy={busy}>{t('Save')}</Button></form></Modal>}
  </div>}</Load>;
}
