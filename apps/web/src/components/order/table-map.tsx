'use client';
import { Button, Modal, cx, useAction } from '@/components/ui';
import { api, useNow } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';

export interface TableV { id: string; number: number; seats: number; area: string; state: string; stateSince: string; stateSource: string; mine: boolean; session: { id: string; pending: number; ready: number; cooking: number; orders: number; totalPaise: number; bill: { id: string; status: string } | null } | null }
export const STATES: Record<string, { label: string; box: string }> = {
  vacant_clean: { label: 'Vacant, clean', box: 'border-leaf/50 bg-mint' },
  occupied: { label: 'Occupied', box: 'border-tide/50 bg-tide-soft' },
  vacated_needs_cleaning: { label: 'Needs cleaning', box: 'border-turmeric bg-turmeric-soft' },
  cleaning: { label: 'Cleaning', box: 'border-plum/50 bg-plum-soft' },
};
export const since = (ms: number, t: (s: string, v?: Record<string, number>) => string) => { const m = Math.max(0, Math.floor(ms / 60_000)); return m < 1 ? t('just now') : m < 60 ? t('{m} min', { m }) : t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }); };

/** Live table map. State is always written out, never shown by colour alone. */
export function TableMap({ tables, offset, onPick }: { tables: TableV[]; offset: number; onPick(t: TableV): void }) {
  const t = useT();
  const now = useNow(10_000) + offset;
  return (
    <div className="space-y-6">{[...new Set(tables.map((x) => x.area))].map((area) => (
      <section key={area}><h2 className="mb-2 text-lg font-semibold">{area}</h2>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">{tables.filter((x) => x.area === area).map((x) => {
          const st = STATES[x.state]; const s = x.session;
          const note = s?.pending ? t('Order to confirm') : s?.ready ? t('Ready to serve') : s?.bill?.status === 'ISSUED' ? t('Bill given') : s?.cooking ? t('In the kitchen') : s?.orders ? t('Served') : s ? t('No order yet') : '';
          return <li key={x.id}><button type="button" onClick={() => onPick(x)} className={cx('flex h-full min-h-28 w-full flex-col rounded-xl border-2 p-3 text-left transition-shadow hover:shadow-md', st.box)}>
            <span className="flex w-full items-baseline justify-between"><span className="text-2xl font-bold">{x.number}</span><span className="text-sm text-muted">{since(now - Date.parse(x.stateSince), t)}</span></span>
            <span className="text-sm font-semibold">{t(st.label)}</span>
            {note && <span className={cx('mt-auto pt-1 text-sm', !!(s?.pending || s?.ready) && 'font-bold text-chilli')}>{note}</span>}
            {!!s?.totalPaise && <span className="num text-sm">{formatPaise(s.totalPaise)}</span>}
          </button></li>;
        })}</ul></section>))}</div>
  );
}

const NEXT: Record<string, string[]> = { vacant_clean: ['occupied', 'vacated_needs_cleaning'], occupied: ['vacated_needs_cleaning', 'vacant_clean'], vacated_needs_cleaning: ['vacant_clean', 'cleaning'], cleaning: ['vacant_clean', 'vacated_needs_cleaning'] };
const ACTION: Record<string, string> = { vacant_clean: 'Mark clean', occupied: 'Mark occupied', vacated_needs_cleaning: 'Mark needs cleaning', cleaning: 'Start cleaning' };
/** An empty table: seat guests, or correct its state. What staff say always beats the camera. */
export function EmptyTable({ table, close, seated }: { table: TableV; close(): void; seated(id: string): void }) {
  const t = useT();
  const { busy, run } = useAction();
  return (
    <Modal title={t('Table {n}', { n: table.number })} onClose={close}>
      <p className="mb-1 text-lg font-semibold">{t(STATES[table.state].label)}</p>
      {(table.stateSource === 'camera' || table.stateSource === 'vision') && <p className="mb-4 text-sm text-muted">{table.state === 'vacant_clean' ? t('The table looks clear to the camera. Correct it if that is wrong.') : t('Seen by the camera. Correct it if that is wrong.')}</p>}
      <div className="grid gap-2">
        <Button size="lg" busy={busy} onClick={async () => { const r = await run(() => api<{ sessionId: string }>('/sessions', 'POST', { tableId: table.id, covers: table.seats })); if (r) seated(r.sessionId); }}>{t('Seat guests and take an order')}</Button>
        {NEXT[table.state].map((s) => <Button key={s} tone="plain" size="lg" busy={busy} onClick={async () => { if (await run(() => api(`/tables/${table.id}/state`, 'POST', { state: s }), t('Table updated'))) close(); }}>{t(ACTION[s])}</Button>)}
      </div>
    </Modal>
  );
}
