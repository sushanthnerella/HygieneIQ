'use client';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { minutesToClock } from '@/lib/time';

/** One hue, light to dark: more orders, darker cell. Every cell carries its number, so colour is never the only cue. */
const ramp = ['#eef5f1', '#d3e7dc', '#a9d0bc', '#74b396', '#3f9170', '#1d6f50', '#124a35'];
export function RushMap({ days }: { days: { dayKey: string; day: string; special: string | null; hours: { hour: number; orders: number }[] }[] }) {
  const t = useT();
  const hours = [...new Set(days.flatMap((d) => d.hours.map((h) => h.hour)))].sort((a, b) => a - b);
  const max = Math.max(1, ...days.flatMap((d) => d.hours.map((h) => h.orders)));
  return (
    <div className="overflow-x-auto"><table className="num w-full border-separate border-spacing-0.5 text-sm">
      <caption className="sr-only">{t('Expected orders for each hour of the next 7 days')}</caption>
      <thead><tr><th scope="col" className="text-left font-medium text-muted">{t('Day')}</th>{hours.map((h) => <th key={h} scope="col" className="px-1 font-normal text-muted">{minutesToClock(h * 60).replace(':00 ', ' ')}</th>)}</tr></thead>
      <tbody>{days.map((d) => <tr key={d.dayKey}><th scope="row" className="pr-2 text-left font-medium whitespace-nowrap">{t(d.day)} {Number(d.dayKey.slice(8))}{d.special && <span className="block text-xs font-normal text-turmeric-ink">{d.special}</span>}</th>
        {hours.map((h) => { const v = d.hours.find((x) => x.hour === h)?.orders ?? 0, i = Math.min(ramp.length - 1, Math.floor((v / max) * ramp.length)); return <td key={h} title={`${d.day} ${minutesToClock(h * 60)}: ${v.toFixed(1)}`} className="h-9 min-w-9 rounded text-center" style={{ background: ramp[i], color: i >= 4 ? '#fff' : '#14211c' }}>{v >= 0.5 ? Math.round(v) : ''}</td>; })}</tr>)}</tbody>
    </table></div>
  );
}

const SERIES = { actual: '#2360a5', forecast: '#c47d00' };
/** Forecast against actual, by day: two lines, one axis, legend plus end labels, tooltip and a data table. */
export function ForecastVsActual({ rows }: { rows: { label: string; actual: number; forecast: number }[] }) {
  const t = useT();
  const [at, setAt] = useState<number | null>(null);
  if (!rows.length) return null;
  const W = 640, H = 230, L = 38, R = 78, T = 14, B = 28;
  const max = Math.ceil((Math.max(...rows.flatMap((r) => [r.actual, r.forecast])) * 1.1) / 10) * 10 || 10;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, rows.length - 1), y = (v: number) => T + (1 - v / max) * (H - T - B);
  const path = (k: 'actual' | 'forecast') => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r[k])}`).join('');
  const last = rows.at(-1)!, close = Math.abs(y(last.actual) - y(last.forecast)) < 16, dir = last.actual >= last.forecast ? -1 : 1;
  const name = { actual: t('Actual'), forecast: t('Forecast') };
  return (
    <figure>
      <figcaption className="mb-2 flex gap-5 text-sm">{(['actual', 'forecast'] as const).map((k) => <span key={k} className="flex items-center gap-2"><svg width="22" height="8" aria-hidden><line x1="0" y1="4" x2="22" y2="4" stroke={SERIES[k]} strokeWidth="2" strokeDasharray={k === 'forecast' ? '5 3' : undefined} /></svg>{name[k]}</span>)}</figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={t('Orders per day, forecast and actual')} onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(rows.length - 1, Math.round((((e.clientX - b.left) / b.width) * W - L) / ((W - L - R) / Math.max(1, rows.length - 1)))))); }}>
          {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="#d8dfdb" /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="12" fill="#55645d">{Math.round(max * f)}</text></g>)}
          {rows.map((r, i) => <text key={r.label} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" fill="#55645d">{r.label}</text>)}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#55645d" strokeDasharray="2 3" />}
          {(['forecast', 'actual'] as const).map((k) => <g key={k}><path d={path(k)} fill="none" stroke={SERIES[k]} strokeWidth="2" strokeLinejoin="round" strokeDasharray={k === 'forecast' ? '6 4' : undefined} />{rows.map((r, i) => <circle key={i} cx={x(i)} cy={y(r[k])} r="4" fill={SERIES[k]} stroke="#fff" strokeWidth="2" />)}
            <text x={x(rows.length - 1) + 10} y={y(last[k]) + 4 + (close ? (k === 'actual' ? dir : -dir) * 8 : 0)} fontSize="13" fill="#14211c">{name[k]}</text></g>)}
        </svg>
        {at !== null && <div className="pointer-events-none absolute top-0 rounded-lg border border-line bg-white px-3 py-2 text-sm shadow" style={{ left: `${(x(at) / W) * 100}%`, transform: `translateX(${at > rows.length / 2 ? '-110%' : '10%'})` }}><strong>{rows[at].label}</strong><p className="num">{name.actual}: {rows[at].actual}</p><p className="num">{name.forecast}: {Math.round(rows[at].forecast)}</p></div>}
      </div>
      <details className="mt-2 text-sm"><summary className="min-h-9 content-center text-leaf">{t('Show as a table')}</summary><table className="num"><tbody>{rows.map((r) => <tr key={r.label}><th scope="row" className="pr-4 text-left font-medium">{r.label}</th><td className="pr-4">{name.actual} {r.actual}</td><td>{name.forecast} {Math.round(r.forecast)}</td></tr>)}</tbody></table></details>
    </figure>
  );
}
