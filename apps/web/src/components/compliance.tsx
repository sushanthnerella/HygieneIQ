'use client';
import { useState } from 'react';
import { api, readImage, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDateTime, minutesToClock } from '@/lib/time';
import { Badge, Button, Card, Empty, Field, Input, Load, Modal, Table, Textarea, formData, useAction } from './ui';

interface Item { key: string; label: string; type: 'bool' | 'temp'; min?: number; max?: number; photoRequired?: boolean }
interface Tpl { id: string; name: string; cadence: string; dueMin: number; items: Item[]; today: { submittedAt: string; late: boolean; failed: number; staffName: string } | null; overdue: boolean }
interface Hist { id: string; name: string; dayKey: string; submittedAt: string; late: boolean; failed: number; staffName: string }
type Ans = { ok?: boolean; value?: number; note?: string; photo?: string };

export function PhotoInput({ label, onPick, value }: { label: string; onPick(dataUrl: string): void; value?: string }) {
  const t = useT();
  return <Field label={label}>{(id) => <div className="flex items-center gap-3"><input id={id} type="file" accept="image/*" capture="environment" className="min-h-11 w-full text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-mint file:px-4 file:font-semibold file:text-leaf-dark" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onPick(await readImage(f)); }} />{value?.startsWith('data:image') && <img src={value} alt={t('Chosen photo')} className="size-14 rounded-lg object-cover" />}</div>}</Field>;
}
function RunChecklist({ c, done }: { c: Tpl; done(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const [a, setA] = useState<Record<string, Ans>>({});
  const put = (k: string, v: Ans) => setA((s) => ({ ...s, [k]: { ...s[k], ...v } }));
  const left = c.items.filter((i) => (i.type === 'temp' ? a[i.key]?.value === undefined : a[i.key]?.ok === undefined) || (i.photoRequired && !a[i.key]?.photo)).length;
  return (
    <Modal title={t(c.name)} onClose={done}>
      <ul className="space-y-4">{c.items.map((i) => { const v = a[i.key]; const bad = i.type === 'temp' && v?.value !== undefined && (v.value < i.min! || v.value > i.max!); return (
        <li key={i.key} className="border-b border-line pb-4 last:border-0">
          {i.type === 'temp' ? <><Input label={t(i.label)} type="number" step="0.1" inputMode="decimal" hint={t('Should be {a} to {b} °C', { a: i.min!, b: i.max! })} onChange={(e) => put(i.key, { value: e.target.value === '' ? undefined : +e.target.value })} />{bad && <p role="alert" className="mt-1 font-medium text-chilli">{t('Out of range. A task will be created to fix this.')}</p>}</>
            : <><p className="mb-2 font-medium">{t(i.label)}</p><div className="grid grid-cols-2 gap-2">{([[true, 'Yes'], [false, 'No']] as const).map(([ok, l]) => <Button key={l} tone={v?.ok === ok ? (ok ? 'primary' : 'danger') : 'plain'} aria-pressed={v?.ok === ok} aria-label={`${t(i.label)}: ${t(l)}`} onClick={() => put(i.key, { ok })}>{t(l)}</Button>)}</div>{v?.ok === false && <div className="mt-2"><Input label={t('What is wrong?')} onChange={(e) => put(i.key, { note: e.target.value })} /></div>}</>}
          {i.photoRequired && <div className="mt-2"><PhotoInput label={t('Photo proof')} value={v?.photo} onPick={(photo) => put(i.key, { photo })} /></div>}
        </li>); })}</ul>
      <Button size="lg" className="mt-2 w-full" busy={busy} disabled={left > 0} onClick={async () => { const r = await run(() => api<{ late: boolean; failed: number }>(`/checklists/${c.id}/run`, 'POST', { answers: a, clientTime: new Date().toLocaleTimeString() }), t('Checklist saved')); if (r) done(); }}>{left ? t('{n} left to answer', { n: left }) : t('Submit checklist')}</Button>
      <p className="mt-2 text-sm text-muted">{t('The system records the time you submit. It cannot be changed later.')}</p>
    </Modal>
  );
}
export function Checklists({ history }: { history?: boolean }) {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = useApi<{ checklists: Tpl[]; history: Hist[] }>('/checklists', 'compliance clock');
  const [open, setOpen] = useState<Tpl | null>(null);
  return (
    <Load q={q}>{(d) => <div className="space-y-5">
      <ul className="grid gap-3 md:grid-cols-3">{d.checklists.map((c) => <li key={c.id} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4"><div><h3 className="text-lg font-semibold">{t(c.name)}</h3><p className="text-sm text-muted">{c.cadence === 'daily' ? t('Every day by {time}', { time: minutesToClock(c.dueMin) }) : t('Once a week')}, {t('{n} checks', { n: c.items.length })}</p></div>
        {c.today ? <p className="mt-auto"><Badge tone={c.today.late ? 'amber' : 'green'}>{c.today.late ? t('Done late') : t('Done on time')}</Badge> <span className="text-sm text-muted">{c.today.staffName}, {formatDateTime(new Date(c.today.submittedAt), tz)}</span></p>
          : <div className="mt-auto flex items-center justify-between gap-2">{c.overdue ? <Badge tone="red">{t('Overdue')}</Badge> : <span />}<Button aria-label={`${t('Start')}: ${t(c.name)}`} onClick={() => setOpen(c)}>{t('Start')}</Button></div>}</li>)}</ul>
      {history && <Card title={t('Earlier entries')}><Table head={[t('Submitted'), t('Checklist'), t('By'), t('Result')]}>{d.history.map((h) => <tr key={h.id}><td>{formatDateTime(new Date(h.submittedAt), tz)}</td><td>{t(h.name)}</td><td>{h.staffName}</td><td><Badge tone={h.late ? 'amber' : 'green'}>{h.late ? t('Late') : t('On time')}</Badge> {h.failed > 0 && <Badge tone="red">{t('{n} failed', { n: h.failed })}</Badge>}</td></tr>)}</Table></Card>}
      {open && <RunChecklist c={open} done={() => { setOpen(null); q.reload(); }} />}
    </div>}</Load>
  );
}
interface TaskRow { id: string; title: string; detail: string; source: string; severity: string; status: string; dueAt: string | null; createdAt: string; resolution: string }
const SOURCE: Record<string, string> = { checklist: 'From a checklist', feedback: 'From a customer', camera: 'From a camera', manual: 'Added by hand' };
export function Tasks({ canAdd }: { canAdd?: boolean }) {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = useApi<{ tasks: TaskRow[]; now: string }>('/tasks', 'compliance clock');
  const { busy, run } = useAction();
  const [fix, setFix] = useState<TaskRow | null>(null);
  const [add, setAdd] = useState(false);
  const [photo, setPhoto] = useState<string>();
  return (
    <><div className="mb-3 flex justify-end">{canAdd && <Button onClick={() => setAdd(true)}>{t('Add task')}</Button>}</div>
      <Load q={q}>{(d) => d.tasks.length ? <ul className="divide-y divide-line rounded-xl border border-line bg-white">{d.tasks.map((x) => { const over = x.status === 'open' && x.dueAt && Date.parse(x.dueAt) < Date.parse(d.now); return (
        <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-60 flex-1"><p className="flex flex-wrap items-center gap-2"><strong className={x.status === 'done' ? 'text-muted' : ''}>{x.title}</strong>{x.status === 'done' ? <Badge tone="green">{t('Fixed')}</Badge> : <Badge tone={x.severity === 'high' ? 'red' : 'amber'}>{t(x.severity === 'high' ? 'Urgent' : 'To do')}</Badge>}{over && <Badge tone="red">{t('Overdue')}</Badge>}</p><p>{x.detail}</p>{x.resolution && <p className="text-sm">{t('Done')}: {x.resolution}</p>}<p className="text-sm text-muted">{t(SOURCE[x.source] ?? x.source)}, {formatDateTime(new Date(x.createdAt), tz)}</p></div>
          {x.status === 'open' && <Button tone="plain" aria-label={`${t('Mark fixed')}: ${x.title}`} onClick={() => { setPhoto(undefined); setFix(x); }}>{t('Mark fixed')}</Button>}</li>); })}</ul> : <Empty>{t('No tasks. Failed checks, hygiene complaints and confirmed camera events appear here.')}</Empty>}</Load>
      {fix && <Modal title={fix.title} onClose={() => setFix(null)}><form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api(`/tasks/${fix.id}`, 'PATCH', { status: 'done', resolution: f.resolution, photo }), t('Marked as fixed'))) { setFix(null); q.reload(); } }}><Textarea label={t('What did you do to fix it?')} name="resolution" required autoFocus /><PhotoInput label={t('Photo (optional)')} value={photo} onPick={setPhoto} /><Button type="submit" busy={busy}>{t('Mark fixed')}</Button></form></Modal>}
      {add && <Modal title={t('Add task')} onClose={() => setAdd(false)}><form className="space-y-4" onSubmit={async (e) => { if (await run(() => api('/tasks', 'POST', formData(e)), t('Task added'))) { setAdd(false); q.reload(); } }}><Input label={t('What needs fixing?')} name="title" required autoFocus /><Textarea label={t('Details')} name="detail" /><Button type="submit" busy={busy}>{t('Add task')}</Button></form></Modal>}</>
  );
}
