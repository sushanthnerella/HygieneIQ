'use client';
import { useEffect, useState } from 'react';
import { Badge, Card, Load, PageHead, Stat, Table, Tabs, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { formatDay } from '@/lib/time';

interface O { id: string; name: string; city: string; createdAt: string; people: number; features: Record<string, boolean> }
interface R { route: string; count: number; errors: number; p50: number; p95: number }
/** For HygieneIQ staff: switch modules on or off per restaurant. Not a billing screen. */
function Restaurants() {
  const q = useApi<{ outlets: O[] }>('/platform/outlets');
  const { run } = useAction();
  return <Load q={q}>{(d) => <Card><Table head={['Restaurant', 'Joined', 'People', ...Object.keys(d.outlets[0]?.features ?? {})]}>{d.outlets.map((o) => <tr key={o.id}><td className="font-medium">{o.name}<span className="block text-sm text-muted">{o.city}</span></td><td>{formatDay(o.createdAt.slice(0, 10))}</td><td>{o.people}</td>{Object.entries(o.features).map(([k, v]) => <td key={k}><input type="checkbox" className="size-5 accent-leaf" aria-label={`${o.name}: ${k}`} checked={v} onChange={async (e) => { await run(() => api(`/platform/outlets/${o.id}/features`, 'PATCH', { [k]: e.target.checked })); q.reload(); }} /></td>)}</tr>)}</Table></Card>}</Load>;
}
const ms = (n: number) => (n >= 1000 ? `${n / 1000} s` : `${n} ms`);
function Speed() {
  const q = useApi<{ all: R; routes: R[]; slowMs: number; down: string[] }>('/platform/performance');
  const reload = q.reload;
  useEffect(() => { const i = setInterval(reload, 15_000); return () => clearInterval(i); }, [reload]);
  return <Load q={q}>{(d) => <div className="space-y-5">
    {d.down.length > 0 && <p role="alert" className="rounded-lg bg-chilli-soft p-4 text-chilli">Not answering, so calls to it are paused: {d.down.join(', ')}</p>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Requests, last hour" value={d.all.count} /><Stat label="Half were faster than" value={ms(d.all.p50)} /><Stat label="95% were faster than (p95)" value={ms(d.all.p95)} tone={d.all.p95 > d.slowMs ? 'red' : undefined} /><Stat label="Server errors" value={d.all.errors} tone={d.all.errors ? 'red' : undefined} /></div>
    <Card title="By route, slowest first"><Table right={[1, 2, 3, 4]} head={['Route', 'Requests', 'Half within', '95% within', 'Errors']}>{d.routes.map((r) => <tr key={r.route}><td className="font-mono text-sm">{r.route} {r.p95 > d.slowMs && <Badge tone="red">Slow</Badge>}</td><td className="text-right">{r.count}</td><td className="text-right">{ms(r.p50)}</td><td className="text-right">{ms(r.p95)}</td><td className="text-right">{r.errors}</td></tr>)}</Table></Card>
  </div>}</Load>;
}
export default function PlatformPage() {
  const [tab, setTab] = useState<'list' | 'speed'>('list');
  return <main className="mx-auto max-w-6xl p-6"><PageHead title={tab === 'list' ? 'Restaurants' : 'Speed'} sub={tab === 'list' ? 'Switch modules on or off for each restaurant.' : 'How long people wait for the server. Times are rounded up.'} /><Tabs<'list' | 'speed'> value={tab} onChange={setTab} tabs={[{ key: 'list', label: 'Restaurants' }, { key: 'speed', label: 'Speed' }]} />{tab === 'list' ? <Restaurants /> : <Speed />}</main>;
}
