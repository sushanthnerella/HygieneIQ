'use client';
import { useState } from 'react';
import { ForecastVsActual, RushMap } from '@/components/chart';
import { Badge, Button, Card, Input, Load, PageHead, Stat, Table, Tabs, formData, useAction, type Tone } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';
import { formatDay, minutesToClock } from '@/lib/time';

interface FC { historyDays: number; days: { dayKey: string; day: string; special: string | null; orders: number; covers: number; hours: { hour: number; orders: number }[]; staffing: { lunch: { waiters: number; kitchen: number }; dinner: { waiters: number; kitchen: number } }; prep: { name: string; qty: number }[] }[]; rushHours: { day: string; dayKey: string; from: number; to: number; orders: number }[]; staffRule: { ordersPerWaiterHour: number; ordersPerCookHour: number }; accuracy: { mape: number; wape: number; from: string; pairs: { dayKey: string; predicted: number; actual: number }[] }; specialDays: { id: string; dayKey: string; name: string; multiplier: number }[] }
function Forecast() {
  const t = useT();
  const q = useApi<FC>('/ai/forecast', 'clock');
  const { busy, run } = useAction();
  const hr = (h: number) => minutesToClock(h * 60).replace(':00', '');
  return <Load q={q}>{(d) => { if (d.historyDays < 7) return <Card><p>{t('The forecast needs at least a week of orders. You have {n} days so far.', { n: d.historyDays })}</p></Card>; const by = new Map<string, { actual: number; forecast: number }>(); d.accuracy.pairs.forEach((p) => { const v = by.get(p.dayKey) ?? { actual: 0, forecast: 0 }; v.actual += p.actual; v.forecast += p.predicted; by.set(p.dayKey, v); }); return <div className="space-y-5">
    <Card title={t('Expected orders, next 7 days')}><RushMap days={d.days} /><p className="mt-3"><strong>{t('Rush hours')}:</strong> {d.rushHours.length ? d.rushHours.map((r) => `${t(r.day)} ${hr(r.from)}–${hr(r.to)}`).join(', ') : t('none stand out')}</p></Card>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={t('Last 7 days: forecast against actual')}><ForecastVsActual rows={[...by].map(([k, v]) => ({ label: formatDay(k).split(' ').slice(0, 2).join(' '), ...v }))} /><p className="mt-3 text-sm text-muted">{t('Hourly error {a}% on average, {b}% when busy hours count more. Measured on days the forecast had not seen.', { a: Math.round(d.accuracy.mape * 100), b: Math.round(d.accuracy.wape * 100) })}</p></Card>
      <Card title={t('Suggested staff')}><Table right={[1, 2, 3]} head={[t('Day'), t('Orders'), t('Lunch: waiters / kitchen'), t('Dinner: waiters / kitchen')]}>{d.days.map((x) => <tr key={x.dayKey}><td>{t(x.day)}, {formatDay(x.dayKey)}</td><td className="text-right">{Math.round(x.orders)}</td><td className="text-right">{x.staffing.lunch.waiters} / {x.staffing.lunch.kitchen}</td><td className="text-right">{x.staffing.dinner.waiters} / {x.staffing.dinner.kitchen}</td></tr>)}</Table><p className="mt-3 text-sm text-muted">{t('Assumes one waiter per {a} orders an hour and one cook per {b}.', { a: d.staffRule.ordersPerWaiterHour, b: d.staffRule.ordersPerCookHour })}</p></Card>
      <Card title={t('Prepare for today')}><Table right={[1]} head={[t('Dish'), t('Portions')]}>{d.days[0].prep.slice(0, 12).map((p) => <tr key={p.name}><td>{p.name}</td><td className="text-right font-semibold">{p.qty}</td></tr>)}</Table></Card>
      <Card title={t('Holidays and festivals')}><p className="mb-3 text-muted">{t('Tell the forecast about days that will be busier or quieter than usual.')}</p>{d.specialDays.length > 0 && <ul className="mb-4 divide-y divide-line">{d.specialDays.map((s) => <li key={s.id} className="flex items-center justify-between py-1"><span>{formatDay(s.dayKey)}, {s.name} ({Math.round(s.multiplier * 100)}%)</span><Button size="sm" tone="ghost" aria-label={`${t('Remove')}: ${s.name}`} onClick={async () => { await run(() => api(`/ai/special-days/${s.id}`, 'DELETE')); q.reload(); }}>{t('Remove')}</Button></li>)}</ul>}
        <form className="space-y-3" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/ai/special-days', 'POST', { dayKey: f.dayKey, name: f.name, multiplier: +f.pct / 100 }), t('Saved'))) q.reload(); }}><div className="grid grid-cols-2 gap-3"><Input label={t('Day')} name="dayKey" type="date" required /><Input label={t('% of a normal day')} name="pct" type="number" min={0} max={500} defaultValue={130} required /></div><Input label={t('Name')} name="name" required placeholder="Sankranti" /><Button type="submit" busy={busy}>{t('Add day')}</Button></form></Card>
    </div></div>; }}</Load>;
}
type Ans = { q: string; answer: string; rows: Record<string, string | number | null>[]; refused: boolean; range?: { from: string; to: string }; model: string };
function Ask() {
  const t = useT();
  const { busy, run } = useAction();
  const [log, setLog] = useState<Ans[]>([]);
  const [text, setText] = useState('');
  const go = async (question: string) => { const r = await run(() => api<Omit<Ans, 'q'>>('/ai/ask', 'POST', { question })); if (r) { setLog((l) => [{ q: question, ...r }, ...l]); setText(''); } };
  return <div className="max-w-3xl space-y-4">
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void go(text); }}><div className="flex-1"><Input label={t('Ask about your restaurant')} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={t('Top 5 dishes last week?')} /></div><Button type="submit" busy={busy}>{busy ? t('Thinking…') : t('Ask')}</Button></form>
    <div className="flex flex-wrap gap-2">{['Top 5 dishes last week?', 'How much did we sell yesterday?', 'What do customers complain about?', 'When will it be busy this weekend?', 'What expires soon?'].map((x) => <Button key={x} size="sm" tone="plain" disabled={busy} onClick={() => go(t(x))}>{t(x)}</Button>)}</div>
    <ul className="space-y-3" aria-live="polite">{log.map((a, i) => <li key={log.length - i}><Card><p className="text-muted">{a.q}</p><p className={`mt-1 text-lg ${a.refused ? 'text-chilli' : ''}`}>{a.answer}</p>{a.rows.length > 0 && <details className="mt-2" open={a.rows.length <= 10}><summary className="min-h-9 content-center text-sm font-semibold text-leaf">{t('Figures')}</summary><Table head={Object.keys(a.rows[0])}>{a.rows.map((r, k) => <tr key={k}>{Object.values(r).map((v, n) => <td key={n}>{v}</td>)}</tr>)}</Table></details>}<p className="mt-2 text-sm text-muted">{t('The numbers come straight from your records. AI only picked the report ({m}).', { m: a.model })}</p></Card></li>)}</ul></div>;
}
interface ME { days: number; advice: Record<string, string>; items: { id: string; name: string; category: string; qty: number; pricePaise: number; costPaise: number; marginPaise: number; hasRecipe: boolean; rating: number | null; class: string }[] }
const CLS: Record<string, Tone> = { Star: 'green', Plowhorse: 'blue', Puzzle: 'amber', Dog: 'red' };
function MenuReport() {
  const t = useT();
  const q = useApi<ME>('/ai/menu-engineering');
  const [f, setF] = useState('');
  return <Load q={q}>{(d) => <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(d.advice).map(([k, a]) => <button key={k} type="button" aria-pressed={f === k} onClick={() => setF(f === k ? '' : k)} className={`rounded-xl border bg-white p-4 text-left ${f === k ? 'border-leaf ring-2 ring-leaf' : 'border-line'}`}><span className="flex items-center justify-between"><Badge tone={CLS[k]}>{t(k)}</Badge><strong className="num text-xl">{d.items.filter((i) => i.class === k).length}</strong></span><span className="mt-2 block text-sm">{t(a)}</span></button>)}</div>
    <Card title={t('Dishes, last {n} days', { n: d.days })}><Table right={[2, 3, 4, 5, 6]} head={[t('Dish'), t('Group'), t('Sold'), t('Average price'), t('Ingredient cost'), t('Earns per plate'), t('Rating')]}>{d.items.filter((i) => !f || i.class === f).map((i) => <tr key={i.id}><td className="font-medium">{i.name}<span className="block text-sm font-normal text-muted">{i.category}</span></td><td><Badge tone={CLS[i.class]}>{t(i.class)}</Badge></td><td className="text-right">{i.qty}</td><td className="text-right">{formatPaise(i.pricePaise)}</td><td className="text-right">{i.hasRecipe ? formatPaise(i.costPaise) : t('no recipe')}</td><td className="text-right font-semibold">{formatPaise(i.marginPaise)}</td><td className="text-right">{i.rating?.toFixed(1) ?? '–'}</td></tr>)}</Table></Card></div>}</Load>;
}
interface St { mode: string; ollama: boolean; textModel: string; writingModel: string; visionModel: string; total: number; fallbacks: number; runs: { id: string; task: string; model: string; latencyMs: number; fallbackUsed: boolean; error: string }[] }
function Status() {
  const t = useT();
  const q = useApi<St>('/ai/status');
  return <Load q={q}>{(d) => <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label={t('Local AI (Ollama)')} value={d.ollama ? t('Running') : t('Off')} sub={d.ollama ? t('Nothing leaves this computer') : t('Built-in rules are used instead')} /><Stat label={t('Text model')} value={<span className="text-lg">{d.textModel}</span>} /><Stat label={t('Writing and photo models')} value={<span className="text-lg">{[...new Set([d.writingModel, d.visionModel])].join(', ')}</span>} /><Stat label={t('Answered by rules')} value={`${d.fallbacks} / ${d.total}`} /></div>
    {d.runs.length > 0 && <Card title={t('Latest requests')}><Table right={[2]} head={[t('Job'), t('Model'), t('Time'), t('Note')]}>{d.runs.map((r) => <tr key={r.id}><td>{r.task.replaceAll('_', ' ')}</td><td>{r.model}</td><td className="text-right">{(r.latencyMs / 1000).toFixed(1)} s</td><td className="text-sm text-muted">{r.error}</td></tr>)}</Table></Card>}</div>}</Load>;
}
function Digest() { const t = useT(); const [p, setP] = useState('day'); const q = useApi<{ text: string }>(`/ai/digest?period=${p}`); return <div className="max-w-2xl space-y-3"><div className="flex gap-2"><Button tone={p === 'day' ? 'primary' : 'plain'} onClick={() => setP('day')}>{t('Yesterday')}</Button><Button tone={p === 'week' ? 'primary' : 'plain'} onClick={() => setP('week')}>{t('Last 7 days')}</Button></div><Load q={q}>{(d) => <Card><p className="whitespace-pre-line">{d.text}</p></Card>}</Load><p className="text-sm text-muted">{t('Sent to the owner and managers on WhatsApp at 8 AM, with a weekly one on Mondays.')}</p></div>; }

export default function InsightsPage() {
  const t = useT();
  const [tab, setTab] = useState<string>('forecast');
  return <><PageHead title={t('Insights')} /><Tabs value={tab} onChange={setTab} tabs={[{ key: 'forecast', label: t('Forecast') }, { key: 'ask', label: t('Ask your data') }, { key: 'menu', label: t('Menu report') }, { key: 'digest', label: t('Digest') }, { key: 'status', label: t('AI status') }]} />
    {tab === 'forecast' && <Forecast />}{tab === 'ask' && <Ask />}{tab === 'menu' && <MenuReport />}{tab === 'digest' && <Digest />}{tab === 'status' && <Status />}</>;
}
