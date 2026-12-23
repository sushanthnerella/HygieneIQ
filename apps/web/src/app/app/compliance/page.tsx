'use client';
import { useState } from 'react';
import { Checklists, PhotoInput, Tasks } from '@/components/compliance';
import { Badge, Button, Card, Empty, Input, Load, Modal, PageHead, Select, Table, Tabs, Textarea, btn, formData, useAction, type Tone } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDay } from '@/lib/time';

const due = (n: number | null, t: (s: string, v?: Record<string, number>) => string): [string, Tone] => (n === null ? [t('No date'), 'grey'] : n < 0 ? [t('Expired {n} days ago', { n: -n }), 'red'] : n <= 30 ? [t('{n} days left', { n }), 'amber'] : [t('{n} days left', { n }), 'green']);

interface Ready { score: number; parts: { key: string; label: string; points: number; max: number }[]; reasons: string[] }
function Readiness() {
  const t = useT();
  const q = useApi<Ready>('/compliance/readiness', 'compliance clock');
  return <Load q={q}>{(d) => <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
    <Card><p className="text-muted">{t('Readiness')}</p><p className="num text-6xl font-bold">{d.score}<span className="text-2xl font-normal text-muted"> / 100</span></p><p className="mt-2 text-sm text-muted">{t('Your own self-check, worked out from the points on the right. It is not an official FSSAI rating.')}</p><a className={`${btn()} mt-4 w-full`} target="_blank" href={fileUrl('/compliance/inspection.pdf')}>{t('Inspection report (PDF)')}</a></Card>
    <Card title={t('How the score is made')}><ul className="space-y-3">{d.parts.map((p) => <li key={p.key}><div className="flex justify-between"><span>{t(p.label)}</span><span className="num font-semibold">{p.points} / {p.max}</span></div><div className="mt-1 h-2 rounded-full bg-page" aria-hidden><div className="h-2 rounded-full bg-leaf" style={{ width: `${(p.points / p.max) * 100}%` }} /></div></li>)}</ul>
      {d.reasons.length > 0 && <><h3 className="mt-5 font-semibold">{t('What to fix')}</h3><ul className="mt-1 list-disc space-y-1 pl-5">{d.reasons.map((r) => <li key={r}>{r}</li>)}</ul></>}</Card></div>}</Load>;
}
interface Docs { types: { key: string; label: string }[]; staff: { id: string; name: string }[]; documents: { id: string; type: string; typeLabel: string; title: string; number: string; expiresOn: string | null; daysLeft: number | null; staffName: string | null; fileId: string | null }[] }
function Documents() {
  const t = useT();
  const me = useMe();
  const q = useApi<Docs>('/documents', 'compliance clock');
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'fssai_licence', number: '', issuedOn: '', expiresOn: '', staffId: '' });
  const [photo, setPhoto] = useState<string>();
  const [read, setRead] = useState('');
  const start = () => { setF({ type: 'fssai_licence', number: '', issuedOn: '', expiresOn: '', staffId: '' }); setPhoto(undefined); setRead(''); setOpen(true); };
  const personal = f.type === 'medical' || f.type === 'fostac';
  return <>
    <div className="mb-3 flex justify-end"><Button onClick={start}>{t('Add document')}</Button></div>
    <Load q={q}>{(d) => <>{d.documents.length ? <Card><Table head={[t('Document'), t('Number'), t('Expires'), t('Status'), '']}>{d.documents.map((x) => { const [l, tone] = due(x.daysLeft, t); return <tr key={x.id}><td className="font-medium">{t(x.typeLabel)}{x.staffName && <span className="block text-sm text-muted">{x.staffName}</span>}</td><td>{x.number || '–'}</td><td>{x.expiresOn ? formatDay(x.expiresOn) : '–'}</td><td><Badge tone={tone}>{l}</Badge></td><td className="text-right whitespace-nowrap">{x.fileId && <a className="inline-flex min-h-9 items-center px-2 font-semibold text-leaf underline" target="_blank" href={fileUrl(`/files/${x.fileId}`)}>{t('View')}</a>}{me.role !== 'consultant' && <Button size="sm" tone="ghost" aria-label={`${t('Remove')}: ${x.typeLabel} ${x.staffName ?? ''}`} onClick={async () => { if (confirm(t('Remove this document?'))) { await run(() => api(`/documents/${x.id}`, 'DELETE')); q.reload(); } }}>{t('Remove')}</Button>}</td></tr>; })}</Table></Card> : <Empty>{t('Add your FSSAI licence first. You will get reminders 60, 30, 15, 7 and 1 days before it expires.')}</Empty>}
      {open && <Modal title={t('Add document')} onClose={() => setOpen(false)}><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const label = d.types.find((x) => x.key === f.type)!.label; if (await run(() => api('/documents', 'POST', { type: f.type, title: label, number: f.number, issuedOn: f.issuedOn || null, expiresOn: f.expiresOn || null, staffId: personal ? f.staffId : null, dataUrl: photo }), t('Document saved'))) { setOpen(false); q.reload(); } }}>
        <PhotoInput label={t('Photo of the certificate')} value={photo} onPick={async (p) => { setPhoto(p); setRead(t('Reading the photo…')); const r = await run(() => api<{ data: { type: string; number: string; issuedOn: string | null; expiresOn: string | null }; model: string }>('/documents/ocr', 'POST', { dataUrl: p })); if (r) { setF((s) => ({ ...s, type: r.data.type, number: r.data.number, issuedOn: r.data.issuedOn ?? '', expiresOn: r.data.expiresOn ?? '' })); setRead(t('Filled in from the photo. Check every field before saving.')); } else setRead(''); }} />
        {read && <p role="status" className="rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{read}</p>}
        <Select label={t('Type')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{d.types.map((x) => <option key={x.key} value={x.key}>{t(x.label)}</option>)}</Select>
        {personal && <Select label={t('Staff member')} required value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">{t('Choose')}</option>{d.staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
        <Input label={t('Number')} value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        <div className="grid grid-cols-2 gap-3"><Input label={t('Issued on')} type="date" value={f.issuedOn} onChange={(e) => setF({ ...f, issuedOn: e.target.value })} /><Input label={t('Expires on')} type="date" value={f.expiresOn} onChange={(e) => setF({ ...f, expiresOn: e.target.value })} /></div>
        <Button type="submit" busy={busy}>{t('Save document')}</Button></form></Modal>}</>}</Load></>;
}
interface Ob { id: string; name: string; frequencyDays: number; nextDueOn: string | null; daysLeft: number | null }
function Calendar() {
  const t = useT();
  const q = useApi<{ templateVersion: string; items: Ob[] }>('/compliance/calendar', 'compliance clock');
  const { run } = useAction();
  return <Load q={q}>{(d) => <Card title={t('What is due next')}><Table head={[t('Duty'), t('Repeat every (days)'), t('Next due'), t('Status')]}>{d.items.map((o) => { const [l, tone] = due(o.daysLeft, t); return <tr key={o.id}><td className="font-medium">{t(o.name)}</td><td><input aria-label={`${t('Repeat every (days)')}: ${o.name}`} type="number" min={1} defaultValue={o.frequencyDays} className="min-h-10 w-24 rounded-lg border border-line px-2" onBlur={(e) => { if (+e.target.value !== o.frequencyDays) void run(() => api(`/obligations/${o.id}`, 'PATCH', { frequencyDays: +e.target.value }), t('Saved')); }} /></td><td>{o.nextDueOn ? formatDay(o.nextDueOn) : '–'}</td><td><Badge tone={tone}>{l}</Badge></td></tr>; })}</Table><p className="mt-3 text-sm text-muted">{t('Template {v}. Ask a food-safety consultant to confirm these intervals for your state.', { v: d.templateVersion })}</p></Card>}</Load>;
}
interface Notice { id: string; refNo: string; authority: string; deadline: string; daysLeft: number; status: string; items: { text: string; done: boolean; note: string }[] }
function Notices() {
  const t = useT();
  const q = useApi<{ notices: Notice[] }>('/notices', 'compliance');
  const { busy, run } = useAction();
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState<{ n: Notice; i: number } | null>(null);
  const [photo, setPhoto] = useState<string>();
  return <><div className="mb-3 flex justify-end"><Button onClick={() => setAdd(true)}>{t('Add notice')}</Button></div>
    <Load q={q}>{(d) => d.notices.length ? <div className="space-y-4">{d.notices.map((n) => { const [l, tone] = due(n.daysLeft, t); return <Card key={n.id} title={`${n.refNo}${n.authority ? `, ${n.authority}` : ''}`} action={<span className="flex items-center gap-2"><Badge tone={n.status === 'closed' ? 'green' : tone}>{n.status === 'closed' ? t('All corrected') : l}</Badge><a className={btn('plain', 'sm')} target="_blank" href={fileUrl(`/notices/${n.id}/response.pdf`)}>{t('Response pack (PDF)')}</a></span>}>
      <ul className="divide-y divide-line">{n.items.map((x, i) => <li key={i} className="flex items-center justify-between gap-3 py-2"><span>{x.text}{x.note && <span className="block text-sm text-muted">{x.note}</span>}</span>{x.done ? <Badge tone="green">{t('Corrected')}</Badge> : <Button size="sm" tone="plain" onClick={() => { setPhoto(undefined); setEdit({ n, i }); }}>{t('Mark corrected')}</Button>}</li>)}</ul></Card>; })}</div> : <Empty>{t('No improvement notices. If an officer gives you one, add it here to track each point and its deadline.')}</Empty>}</Load>
    {add && <Modal title={t('Add notice')} onClose={() => setAdd(false)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/notices', 'POST', { ...f, items: f.items.split('\n').map((x) => x.trim()).filter(Boolean) }), t('Notice added'))) { setAdd(false); q.reload(); } }}><Input label={t('Notice number')} name="refNo" required autoFocus /><Input label={t('Issued by')} name="authority" /><div className="grid grid-cols-2 gap-3"><Input label={t('Issued on')} name="issuedOn" type="date" required /><Input label={t('Reply by')} name="deadline" type="date" required /></div><Textarea label={t('Points to correct, one per line')} name="items" required rows={5} /><Button type="submit" busy={busy}>{t('Save')}</Button></form></Modal>}
    {edit && <Modal title={edit.n.items[edit.i].text} onClose={() => setEdit(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api(`/notices/${edit.n.id}/items/${edit.i}`, 'PATCH', { done: true, note: f.note, photo }), t('Saved'))) { setEdit(null); q.reload(); } }}><Textarea label={t('What did you do to fix it?')} name="note" required autoFocus /><PhotoInput label={t('Photo (optional)')} value={photo} onPick={setPhoto} /><Button type="submit" busy={busy}>{t('Mark corrected')}</Button></form></Modal>}</>;
}
const TABS = [['ready', 'Readiness'], ['docs', 'Documents'], ['checks', 'Checklists'], ['tasks', 'Tasks'], ['calendar', 'Calendar'], ['notices', 'Notices']] as const;
export default function CompliancePage() {
  const t = useT();
  const [tab, setTab] = useState<string>('ready');
  return <><PageHead title={t('Food safety')} sub={t('Helps you stay inspection-ready. It does not replace a certificate or legal advice.')} /><Tabs tabs={TABS.map(([key, l]) => ({ key: key as string, label: t(l) }))} value={tab} onChange={setTab} />
    {tab === 'ready' && <Readiness />}{tab === 'docs' && <Documents />}{tab === 'checks' && <Checklists history />}{tab === 'tasks' && <Tasks canAdd />}{tab === 'calendar' && <Calendar />}{tab === 'notices' && <Notices />}</>;
}
