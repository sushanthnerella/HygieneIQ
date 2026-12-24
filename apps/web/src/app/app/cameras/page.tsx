'use client';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, Empty, Input, Load, Modal, PageHead, Select, Tabs, btn, cx, formData, useAction, type Tone } from '@/components/ui';
import { api, fileUrl, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDateTime } from '@/lib/time';

type Pt = [number, number];
interface Zone { kind: string; label: string; tableId: string | null; polygon: Pt[] }
interface Cam { id: string; name: string; role: string; sourceType: string; sourceLabel: string; width: number; height: number; health: string; detections: string[]; snapshotFileId: string | null; zones: Zone[]; suitability: { score: number; people?: number; tables: Record<string, { pixels: number; ok: boolean }>; uses: { key: string; label: string; rating: string; why: string; allowed: boolean }[] } | null }
const HEALTH: Record<string, [string, Tone]> = { ok: ['Working', 'green'], unknown: ['Waiting for first picture', 'grey'], offline: ['Offline', 'red'], frozen: ['Picture frozen', 'red'], too_dark: ['Too dark', 'amber'], blurred: ['Blurred', 'amber'], blocked_or_moved: ['Blocked or moved', 'red'] };
const RATE: Record<string, [string, Tone]> = { good: ['Good', 'green'], moderate: ['Moderate', 'blue'], best_effort: ['Best effort', 'amber'], poor: ['Poor', 'red'], not_supported: ['Not supported', 'grey'] };
const ROLE: Record<string, string> = { dining: 'Dining area', kitchen: 'Kitchen line', wash: 'Wash area, store or back door' };

/** Tap corners around each table on a still picture. */
function ZoneEditor({ cam, tables, close }: { cam: Cam; tables: { id: string; number: number }[]; close(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const [zones, setZones] = useState<Zone[]>(cam.zones);
  const [pts, setPts] = useState<Pt[]>([]);
  const [target, setTarget] = useState(tables.find((x) => !cam.zones.some((z) => z.tableId === x.id))?.id ?? '');
  const svg = useRef<SVGSVGElement>(null);
  const table = cam.role === 'dining';
  const name = (z: Zone) => (z.tableId ? `${tables.find((x) => x.id === z.tableId)?.number ?? '?'}` : z.label);
  const finish = () => { setZones([...zones.filter((z) => !table || z.tableId !== target), { kind: table ? 'table' : 'zone', label: table ? '' : t('Work area'), tableId: table ? target : null, polygon: pts }]); setPts([]); setTarget(tables.find((x) => x.id !== target && !zones.some((z) => z.tableId === x.id))?.id ?? ''); };
  return (
    <Modal wide title={t('Mark areas: {name}', { name: cam.name })} onClose={close}>
      <p className="mb-3 text-muted">{table ? t('Choose a table, then tap the corners around it, including its chairs. Do this while the tables are clean and empty: this picture is what the camera compares against.') : t('Tap the corners of the area where staff work.')}</p>
      <div className="mb-3 flex flex-wrap items-end gap-2">{table && <Select label={t('Table')} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">{t('Choose')}</option>{tables.map((x) => <option key={x.id} value={x.id}>{x.number}{zones.some((z) => z.tableId === x.id) ? ' ✓' : ''}</option>)}</Select>}
        <Button disabled={pts.length < 3 || (table && !target)} onClick={finish}>{t('Use this shape')}</Button><Button tone="plain" disabled={!pts.length} onClick={() => setPts(pts.slice(0, -1))}>{t('Undo corner')}</Button></div>
      <svg ref={svg} viewBox={`0 0 ${cam.width} ${cam.height}`} className="w-full cursor-crosshair touch-none rounded-lg bg-ink" role="application" aria-label={t('Camera picture. Tap to add corners.')} onClick={(e) => { const m = svg.current!.getScreenCTM()!.inverse(); const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); setPts([...pts, [Math.max(0, Math.round(p.x)), Math.max(0, Math.round(p.y))]]); }}>
        {cam.snapshotFileId && <image href={fileUrl(`/files/${cam.snapshotFileId}`)} width={cam.width} height={cam.height} />}
        {zones.map((z, i) => <g key={i}><polygon points={z.polygon.join(' ')} fill="#eda32333" stroke="#eda323" strokeWidth="2" /><text x={z.polygon[0][0] + 6} y={z.polygon[0][1] + 20} fill="#fff" stroke="#14211c" strokeWidth="3" paintOrder="stroke" fontSize="18" fontWeight="700">{name(z)}</text></g>)}
        {pts.length > 0 && <polyline points={pts.join(' ')} fill="none" stroke="#fff" strokeWidth="2" />}{pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="5" fill="#fff" stroke="#14211c" />)}
      </svg>
      {zones.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{zones.map((z, i) => <li key={i}><Button size="sm" tone="plain" aria-label={t('Remove shape {n}', { n: name(z) })} onClick={() => setZones(zones.filter((_, k) => k !== i))}>{z.tableId ? t('Table {n}', { n: name(z) }) : name(z)} ×</Button></li>)}</ul>}
      <Button className="mt-4" busy={busy} onClick={async () => { if (await run(() => api(`/cameras/${cam.id}/zones`, 'PUT', { zones: zones.map(({ kind, label, tableId, polygon }) => ({ kind, label, tableId, polygon })) }), t('Areas saved'))) close(); }}>{t('Save areas')}</Button>
    </Modal>
  );
}
function LiveView({ cam }: { cam: Cam }) {
  const t = useT();
  const [n, setN] = useState(0);
  const [bad, setBad] = useState(false);
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) { setBad(false); setN((x) => x + 1); } }, 2000); return () => clearInterval(i); }, []);
  const still = cam.snapshotFileId ? fileUrl(`/files/${cam.snapshotFileId}`) : null;
  return <div className="relative aspect-video overflow-hidden rounded-lg bg-ink">{bad ? (still ? <img src={still} alt={t('Last still picture from {name}', { name: cam.name })} className="size-full object-contain opacity-60" /> : <p className="grid size-full place-items-center text-white/70">{t('No picture yet')}</p>)
    : <img src={`${fileUrl(`/cameras/${cam.id}/live.jpg`)}&n=${n}`} alt={t('Live picture from {name}, faces blurred', { name: cam.name })} className="size-full object-contain" onError={() => setBad(true)} />}</div>;
}
function Cameras() {
  const t = useT();
  const q = useApi<{ max: number; cameras: Cam[]; incidents: { id: string; cameraId: string; kind: string; startedAt: string; endedAt: string | null }[] }>('/cameras', 'camera');
  const tables = useApi<{ tables: { id: string; number: number }[] }>('/tables');
  const acc = useApi<Record<'occupancy' | 'cleaning', { decisions: number; overrides: number; accuracy: number | null }>>('/cameras/accuracy', 'table');
  const tz = useMe().outlet!.timezone;
  const { busy, run } = useAction();
  const [add, setAdd] = useState(false);
  const [type, setType] = useState('rtsp');
  const [zones, setZones] = useState<Cam | null>(null);
  return <Load q={q}>{(d) => <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-[70ch] text-muted">{t('Up to {n} low-resolution cameras. No face recognition, and staff are never scored from video.', { n: d.max })}</p><a className={btn('plain')} target="_blank" href={fileUrl('/cameras/notice.pdf')}>{t('CCTV notice (PDF)')}</a>{d.cameras.length < d.max ? <Button onClick={() => setAdd(true)}>{t('Add camera')}</Button> : <Badge>{t('{n} of {n} cameras in use', { n: d.max })}</Badge>}</div>
    {!d.cameras.length && <Empty>{t('Connect the low-resolution stream of a camera you already have.')}</Empty>}
    <div className="grid items-start gap-5 lg:grid-cols-2">{d.cameras.map((c) => <Card key={c.id} title={c.name} action={<Badge tone={HEALTH[c.health][1]}>{t(HEALTH[c.health][0])}</Badge>}>
      <LiveView cam={c} /><p className="mt-2 text-sm text-muted">{t(ROLE[c.role])}, {c.width > 0 && `${c.width}×${c.height}, `}{c.sourceType === 'demo' ? t('rendered demo scene') : c.sourceLabel}</p>
      {c.role === 'dining' && !!c.suitability?.people && <p role="alert" className="mt-3 rounded-lg bg-turmeric-soft p-3 text-sm text-turmeric-ink">{t('People were in the reference picture. Take a new one when the tables are empty and clean, or the camera will misjudge them.')}</p>}
      {c.suitability ? <><h3 className="mt-4 mb-1 font-semibold">{t('What this camera can do')}</h3><ul className="divide-y divide-line">{c.suitability.uses.map((u) => <li key={u.key} className={cx('flex items-start gap-3 py-2', !u.allowed && 'text-muted')}><input type="checkbox" className="mt-1 size-5 shrink-0 accent-leaf" aria-label={t(u.label)} disabled={!u.allowed || busy} checked={c.detections.includes(u.key)} onChange={async (e) => { await run(() => api(`/cameras/${c.id}/detections`, 'PUT', { keys: e.target.checked ? [...c.detections, u.key] : c.detections.filter((k) => k !== u.key) })); q.reload(); }} /><span className="flex-1">{t(u.label)}<span className="block text-sm text-muted">{t(u.why)}</span></span><Badge tone={RATE[u.rating][1]}>{t(RATE[u.rating][0])}</Badge></li>)}</ul></> : <p className="mt-3 text-muted">{t('Waiting for the camera service to check this camera.')}</p>}
      <div className="mt-4 flex flex-wrap gap-2">{c.role !== 'wash' && <Button size="sm" tone="plain" disabled={!c.snapshotFileId} onClick={() => setZones(c)}>{c.role === 'dining' ? t('Mark tables') : t('Mark work area')}</Button>}<Button size="sm" tone="plain" busy={busy} onClick={async () => { await run(() => api(`/cameras/${c.id}/snapshot`, 'POST'), t('New reference picture saved')); q.reload(); }}>{t('Take new reference picture')}</Button><Button size="sm" tone="ghost" onClick={async () => { if (confirm(t('Remove this camera?'))) { await run(() => api(`/cameras/${c.id}`, 'DELETE')); q.reload(); } }}>{t('Remove')}</Button></div>
    </Card>)}</div>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      {acc.data && <Card title={t('How often staff correct the camera')}><dl className="space-y-2">{([['Occupied or vacant', acc.data.occupancy], ['Clean or needs cleaning', acc.data.cleaning]] as const).map(([l, a]) => <div key={l} className="flex justify-between gap-4"><dt>{t(l)}</dt><dd className="num text-right">{a.accuracy === null ? t('no data yet') : t('{p}% right, {o} corrections in {n} calls', { p: Math.round(a.accuracy * 100), o: a.overrides, n: a.decisions })}</dd></div>)}</dl><p className="mt-3 text-sm text-muted">{t('Last 30 days. Counts only mistakes that staff corrected, so the true rate may be lower.')}</p></Card>}
      {d.incidents.length > 0 && <Card title={t('Camera problems')}><ul className="divide-y divide-line">{d.incidents.map((i) => <li key={i.id} className="flex justify-between gap-3 py-2"><span>{d.cameras.find((c) => c.id === i.cameraId)?.name}: {t(HEALTH[i.kind]?.[0] ?? i.kind)}</span><span className="text-sm text-muted">{formatDateTime(new Date(i.startedAt), tz)} {i.endedAt ? t('(fixed)') : ''}</span></li>)}</ul></Card>}</div>
    {add && <Modal title={t('Add camera')} onClose={() => setAdd(false)}><form className="space-y-4" onSubmit={async (e) => { if (await run(() => api('/cameras', 'POST', formData(e)), t('Camera added'))) { setAdd(false); q.reload(); } }}>
      <Input label={t('Name')} name="name" required autoFocus /><Select label={t('What does it see?')} name="role">{Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select>
      <Select label={t('Connection')} name="sourceType" value={type} onChange={(e) => setType(e.target.value)}><option value="rtsp">{t('RTSP stream (most CCTV)')}</option><option value="http">{t('HTTP picture or MJPEG')}</option><option value="file">{t('Bundled sample video')}</option></Select>
      {type === 'file' ? <Select label={t('Video')} name="source"><option>dining-640x360.mp4</option><option>kitchen-640x480.mp4</option><option>store-night-352x288.mp4</option></Select> : <Input label={t('Link')} name="source" required autoComplete="off" placeholder={type === 'rtsp' ? 'rtsp://user:password@192.168.1.20/sub' : 'http://192.168.1.20/snapshot.jpg'} hint={t('Use the substream, not the HD stream. Stored encrypted.')} />}
      <Button type="submit" busy={busy}>{t('Connect and check')}</Button></form></Modal>}
    {zones && tables.data && <ZoneEditor cam={zones} tables={tables.data.tables} close={() => { setZones(null); q.reload(); }} />}
  </div>}</Load>;
}
interface Ev { id: string; type: string; label: string; zone: string; cameraName: string; confidence: number; experimental: boolean; evidenceFileId: string | null; status: string; reviewNote: string; reviewedBy: string; createdAt: string }
function Events() {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = useApi<{ events: Ev[] }>('/vision-events', 'camera');
  const { busy, run } = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  const TONE: Record<string, Tone> = { confirmed: 'red', dismissed: 'grey', inconclusive: 'amber' };
  return <Load q={q}>{(d) => d.events.length ? <ul className="grid gap-4 md:grid-cols-2">{d.events.map((e) => <li key={e.id} className="rounded-xl border border-line bg-white p-4">{e.evidenceFileId ? <img src={fileUrl(`/files/${e.evidenceFileId}`)} alt={t('Evidence, faces blurred')} className="mb-3 aspect-video w-full rounded-lg bg-ink object-contain" /> : <p className="mb-3 rounded-lg bg-page p-4 text-center text-sm text-muted">{t('No picture, or it was deleted after the keeping period.')}</p>}
    <p className="flex flex-wrap items-center gap-2"><strong className="text-lg">{t(e.label)}</strong>{e.status === 'needs_review' ? <Badge tone="amber">{t('AI-detected, needs review')}</Badge> : <Badge tone={TONE[e.status]}>{t(e.status)}</Badge>}{e.experimental && <Badge>{t('Experimental')}</Badge>}</p><p className="text-sm text-muted">{[e.cameraName, e.zone, formatDateTime(new Date(e.createdAt), tz)].filter(Boolean).join(', ')}</p>
    {e.status === 'needs_review' ? <div className="mt-3 space-y-2"><Input label={t('Note (optional)')} value={note[e.id] ?? ''} onChange={(x) => setNote({ ...note, [e.id]: x.target.value })} /><div className="flex flex-wrap gap-2">{([['confirmed', 'Confirm and create task', 'primary'], ['dismissed', 'Dismiss', 'plain'], ['inconclusive', 'Cannot tell', 'plain']] as const).map(([s, l, tone]) => <Button key={s} size="sm" tone={tone} busy={busy} onClick={async () => { await run(() => api(`/vision-events/${e.id}/review`, 'POST', { status: s, note: note[e.id] ?? '' }), s === 'confirmed' ? t('Task created') : t('Saved')); q.reload(); }}>{t(l)}</Button>)}</div></div> : <p className="mt-2 text-sm">{t('Reviewed by {name}', { name: e.reviewedBy })}{e.reviewNote && `: ${e.reviewNote}`}</p>}</li>)}</ul> : <Empty>{t('Nothing to review. Possible hygiene problems from the kitchen and store cameras appear here.')}</Empty>}</Load>;
}
export default function CamerasPage() {
  const t = useT();
  const me = useMe();
  const consultant = me.role === 'consultant';
  const [tab, setTab] = useState<string>(consultant ? 'events' : 'cams');
  return <><PageHead title={t('Cameras')} /><Tabs value={tab} onChange={setTab} tabs={[...(consultant ? [] : [{ key: 'cams', label: t('Cameras') }]), { key: 'events', label: t('Events to review') }]} />{tab === 'cams' && !consultant ? <Cameras /> : <Events />}</>;
}
