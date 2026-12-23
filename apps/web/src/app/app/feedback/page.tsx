'use client';
import { Badge, Card, Empty, Load, PageHead, Stat, Table } from '@/components/ui';
import { useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDateTime } from '@/lib/time';

interface Avg { avg: number; n: number }
interface D { requested: number; received: number; overall: Avg | null; staff: Avg | null; cleanliness: Avg | null; items: { menuItemId: string; name: string; avg: number; n: number }[]; list: { id: string; overall: number; staffRating: number | null; cleanliness: number | null; comment: string; sentiment: string; topics: string[]; submittedAt: string; ratings: { name: string; rating: number | null }[] }[] }
export default function FeedbackAdmin() {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const q = useApi<D>('/feedback', 'feedback');
  const show = (a: Avg | null) => (a ? `${a.avg.toFixed(1)} / 5` : '–');
  const sub = (a: Avg | null) => (a ? t('from {n} ratings', { n: a.n }) : t('no ratings yet'));
  return (
    <><PageHead title={t('Feedback')} sub={t('Every paying guest gets the same form and the same Google review link.')} />
      <Load q={q}>{(d) => d.received ? <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label={t('Overall')} value={show(d.overall)} sub={sub(d.overall)} /><Stat label={t('Service')} value={show(d.staff)} sub={sub(d.staff)} /><Stat label={t('Cleanliness')} value={show(d.cleanliness)} sub={sub(d.cleanliness)} /><Stat label={t('Answered')} value={`${Math.round((d.received / Math.max(1, d.requested)) * 100)}%`} sub={t('{a} of {b} requests', { a: d.received, b: d.requested })} /></div>
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
          <Card title={t('Latest')}><ul className="divide-y divide-line">{d.list.map((f) => <li key={f.id} className="py-3"><p className="flex flex-wrap items-center gap-2"><strong className="num">{f.overall} / 5</strong>{f.sentiment && f.comment && <Badge tone={f.sentiment === 'positive' ? 'green' : f.sentiment === 'negative' ? 'red' : 'grey'}>{t(f.sentiment)}</Badge>}{f.topics.map((x) => <Badge key={x}>{t(x)}</Badge>)}<span className="text-sm text-muted">{formatDateTime(new Date(f.submittedAt), tz)}</span></p>{f.comment && <p className="mt-1">{f.comment}</p>}<p className="mt-1 text-sm text-muted">{f.ratings.filter((r) => r.rating).map((r) => `${r.name} ${r.rating}`).join(', ')}</p></li>)}</ul></Card>
          <Card title={t('Dishes')}><Table right={[1, 2]} head={[t('Dish'), t('Rating'), t('Count')]}>{d.items.map((i) => <tr key={i.menuItemId}><td>{i.name}</td><td className="text-right font-semibold">{i.avg.toFixed(1)}</td><td className="text-right">{i.n}</td></tr>)}</Table></Card></div>
      </div> : <Empty>{t('No feedback yet. Guests get a rating link after they pay.')}</Empty>}</Load></>
  );
}
