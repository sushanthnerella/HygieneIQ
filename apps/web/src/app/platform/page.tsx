'use client';
import { Card, Load, PageHead, Table, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { formatDay } from '@/lib/time';

interface O { id: string; name: string; city: string; createdAt: string; people: number; features: Record<string, boolean> }
/** For HygieneIQ staff: switch modules on or off per restaurant. Not a billing screen. */
export default function PlatformPage() {
  const q = useApi<{ outlets: O[] }>('/platform/outlets');
  const { run } = useAction();
  return <main className="mx-auto max-w-6xl p-6"><PageHead title="Restaurants" sub="Switch modules on or off for each restaurant." /><Load q={q}>{(d) => <Card><Table head={['Restaurant', 'Joined', 'People', ...Object.keys(d.outlets[0]?.features ?? {})]}>{d.outlets.map((o) => <tr key={o.id}><td className="font-medium">{o.name}<span className="block text-sm text-muted">{o.city}</span></td><td>{formatDay(o.createdAt.slice(0, 10))}</td><td>{o.people}</td>{Object.entries(o.features).map(([k, v]) => <td key={k}><input type="checkbox" className="size-5 accent-leaf" aria-label={`${o.name}: ${k}`} checked={v} onChange={async (e) => { await run(() => api(`/platform/outlets/${o.id}/features`, 'PATCH', { [k]: e.target.checked })); q.reload(); }} /></td>)}</tr>)}</Table></Card>}</Load></main>;
}
