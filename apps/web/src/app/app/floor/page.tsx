'use client';
import { useState } from 'react';
import { LinePicker, SessionPanel } from '@/components/order/session-panel';
import { STATES, TableMap, type TableV } from '@/components/order/table-map';
import { Button, Card, Input, Load, Modal, PageHead, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';

interface State { tables: TableV[]; takeaway: { id: string; label: string }[]; alerts: { id: string; title: string; status: string; sessionId: string | null }[] }
export default function FloorPage() {
  const t = useT();
  const me = useMe();
  const q = useApi<State>('/waiter/state', 'alert order ticket table bill session');
  const { busy, run } = useAction();
  const [sid, setSid] = useState<string | null>(null);
  const [table, setTable] = useState<TableV | null>(null);
  const [counter, setCounter] = useState<Parameters<typeof LinePicker>[0]['lines'] | null>(null);
  const [label, setLabel] = useState('');
  return (
    <><PageHead title={t('Tables')}><Button onClick={() => setCounter([])}>{t('New takeaway order')}</Button></PageHead>
      <Load q={q}>{(d) => <div className="space-y-6">
        {d.alerts.length > 0 && <Card title={t('Needs a manager')}><ul className="space-y-2">{d.alerts.map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-chilli">{a.title}</span><span className="flex gap-2">{a.sessionId && <Button size="sm" tone="plain" onClick={() => setSid(a.sessionId)}>{t('Open table')}</Button>}{a.status === 'open' && <Button size="sm" onClick={async () => { await run(() => api(`/alerts/${a.id}/ack`, 'POST')); q.reload(); }}>{t('On it')}</Button>}</span></li>)}</ul></Card>}
        <TableMap tables={d.tables} offset={me.outlet!.clockOffsetMs} onPick={(x) => (x.session ? setSid(x.session.id) : setTable(x))} />
        {d.takeaway.length > 0 && <Card title={t('Takeaway')}><div className="flex flex-wrap gap-2">{d.takeaway.map((s) => <Button key={s.id} tone="plain" onClick={() => setSid(s.id)}>{s.label}</Button>)}</div></Card>}
      </div>}</Load>
      {sid && <SessionPanel id={sid} onClose={() => { setSid(null); q.reload(); }} />}
      {table && <Modal title={t('Table {n}', { n: table.number })} onClose={() => setTable(null)}><p className="mb-4">{t(STATES[table.state].label)}</p><Button size="lg" className="w-full" busy={busy} onClick={async () => { const r = await run(() => api<{ sessionId: string }>('/sessions', 'POST', { tableId: table.id, covers: table.seats })); if (r) { setTable(null); setSid(r.sessionId); q.reload(); } }}>{t('Seat guests and take an order')}</Button></Modal>}
      {counter && <Modal title={t('New takeaway order')} onClose={() => setCounter(null)}><Input label={t('Customer name (optional)')} value={label} onChange={(e) => setLabel(e.target.value)} /><LinePicker lines={counter} setLines={setCounter} /><Button size="lg" className="mt-4 w-full" busy={busy} disabled={!counter.length} onClick={async () => { const r = await run(() => api<{ sessionId: string }>('/counter-orders', 'POST', { label, items: counter.map(({ name: _n, unit: _u, ...x }) => x) }), t('Sent to the kitchen')); if (r) { setCounter(null); setLabel(''); setSid(r.sessionId); q.reload(); } }}>{t('Send to kitchen')}</Button></Modal>}
    </>
  );
}
