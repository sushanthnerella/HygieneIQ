'use client';
import { use } from 'react';
import { Button, Load, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';

interface P { status: string; amountPaise: number; label: string; provider: string; outlet: { name: string; upiVpa: string }; upiLink: string; feedbackUrl: string | null; billUrl: string }
export default function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const t = useT();
  const q = useApi<P>(`/public/pay/${token}`);
  const { busy, run } = useAction();
  const press = async (result: string) => { await run(() => api(`/public/pay/${token}`, 'POST', { result })); q.reload(); };
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-4"><Load q={q}>{(p) => (
      <div className="rounded-2xl border border-line bg-white p-6 text-center">
        <p className="text-muted">{t('Paying {name}', { name: p.outlet.name })}</p><p className="num my-2 text-5xl font-bold">{formatPaise(p.amountPaise)}</p>{p.label && <p className="text-muted">{p.label}</p>}
        {p.status === 'SUCCESS' ? <div className="mt-4 space-y-3"><p className="rounded-lg bg-mint p-3 text-lg font-bold text-leaf-dark">{t('Payment received. Thank you!')}</p>{p.feedbackUrl && <a href={p.feedbackUrl} className="flex min-h-14 items-center justify-center rounded-lg bg-turmeric text-lg font-semibold">{t('Rate your meal')}</a>}<a href={p.billUrl} className="flex min-h-11 items-center justify-center font-semibold text-leaf underline">{t('View bill')}</a></div>
          : p.status === 'CANCELLED' ? <p className="mt-4 rounded-lg bg-chilli-soft p-3 text-chilli">{t('This payment link was replaced. Go back to your bill and pay again.')}</p>
            : <div className="mt-4 space-y-3">
              {p.status === 'FAILED' && <p role="alert" className="rounded-lg bg-chilli-soft p-3 font-semibold text-chilli">{t('Payment failed. No money was taken. You can try again.')}</p>}
              <img src={`/api/public/pay/${token}/qr.png`} alt={t('UPI QR code')} className="mx-auto size-48" /><p className="text-sm text-muted">{p.outlet.upiVpa || 'demo@upi'}</p>
              {p.provider === 'mock' ? <div className="space-y-2 rounded-xl border-2 border-dashed border-turmeric p-4"><p className="font-semibold">{t('Demo payment: no money moves')}</p><Button size="lg" className="w-full" busy={busy} onClick={() => press('success')}>{t('Pay successfully')}</Button><Button tone="plain" className="w-full" busy={busy} onClick={() => press('failure')}>{t('Make it fail')}</Button></div>
                : <><a href={p.upiLink} className="flex min-h-14 items-center justify-center rounded-lg bg-leaf text-lg font-semibold text-white">{t('Open UPI app')}</a><Button tone="plain" className="w-full" onClick={q.reload}>{t('I have paid, check again')}</Button></>}
            </div>}
      </div>)}</Load></main>
  );
}
