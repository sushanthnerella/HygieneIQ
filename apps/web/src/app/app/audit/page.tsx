'use client';
import { Card, Load, More, PageHead, Table } from '@/components/ui';
import { usePages } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDateTime } from '@/lib/time';

interface Entry { id: string; createdAt: string; actorName: string; action: string; entity: string; before: unknown; after: unknown }
const show = (v: unknown) => (v ? Object.entries(v as object).map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(', ') : '–');
export default function AuditPage() {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = usePages<Entry>('/audit', 'entries');
  return (
    <><PageHead title={t('Audit log')} sub={t('Price changes, discounts, voids, refunds, logins and role changes. Nobody can edit or delete these entries.')} />
      <Load q={q}>{(d) => <Card><Table head={[t('When'), t('Who'), t('What'), t('Before'), t('After')]}>
        {d.rows.map((e) => <tr key={e.id} className="align-top text-sm"><td className="whitespace-nowrap">{formatDateTime(new Date(e.createdAt), tz)}</td><td>{e.actorName}</td><td className="font-medium">{e.action}</td><td className="max-w-64 break-words">{show(e.before)}</td><td className="max-w-64 break-words">{show(e.after)}</td></tr>)}
      </Table></Card>}</Load><More q={q} /></>
  );
}
