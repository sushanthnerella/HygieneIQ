'use client';
import { use } from 'react';
import { Invoice, type BillData } from '@/components/order/bill';
import { Load } from '@/components/ui';
import { useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
export default function PublicBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const t = useT();
  const q = useApi<BillData>(`/public/bill/${token}`);
  return <main className="mx-auto max-w-lg space-y-3 p-4"><Load q={q}>{(d) => <><Invoice d={d} /><a className="flex min-h-11 items-center justify-center rounded-lg border border-line bg-white font-semibold" href={`/api/public/bill/${d.publicToken}.pdf`}>{t('Download PDF')}</a>{d.feedbackUrl && <a href={d.feedbackUrl} className="flex min-h-14 items-center justify-center rounded-lg bg-turmeric text-lg font-semibold">{t('Rate your meal')}</a>}</>}</Load></main>;
}
