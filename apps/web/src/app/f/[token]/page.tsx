'use client';
import { use, useState } from 'react';
import { Button, Load, Textarea, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';

const WORDS = ['Bad', 'Not good', 'Okay', 'Good', 'Excellent'];
function Stars({ label, value, set, required }: { label: string; value: number; set(n: number): void; required?: boolean }) {
  const t = useT();
  return (
    <fieldset className="border-b border-line py-3 last:border-0"><legend className="float-left w-full font-semibold">{label}{required && <span className="text-chilli"> *</span>}</legend>
      <div className="clear-both flex items-center">{WORDS.map((w, i) => <label key={w} className="cursor-pointer p-1 has-focus-visible:outline-3 has-focus-visible:outline-turmeric"><input type="radio" name={label} className="sr-only" aria-label={`${label}: ${i + 1}, ${t(w)}`} checked={value === i + 1} onChange={() => set(i + 1)} />
        <svg viewBox="0 0 24 24" className={`size-9 ${i < value ? 'fill-turmeric' : 'fill-line'}`} aria-hidden><path d="m12 2 3 6.6 7.2.8-5.4 4.8 1.5 7.1L12 17.7l-6.3 3.6 1.5-7.1L1.8 9.4 9 8.6z" /></svg></label>)}<span className="ml-2 text-muted">{value ? t(WORDS[value - 1]) : ''}</span></div></fieldset>
  );
}
interface F { outlet: { name: string }; submitted: boolean; items: { id: string; name: string }[]; reviewUrl: string | null }
function Thanks({ url, name }: { url: string | null; name: string }) {
  const t = useT();
  return <div className="rounded-2xl border border-line bg-white p-6 text-center"><h1 className="text-2xl font-bold">{t('Thank you for your feedback')}</h1><p className="mt-2 text-muted">{t('{name} reads every rating.', { name })}</p>{url && <a href={url} target="_blank" rel="noreferrer" className="mt-5 flex min-h-11 items-center justify-center rounded-lg border border-line font-semibold hover:bg-mint">{t('You can also review us on Google')}</a>}</div>;
}
function Form({ f, token }: { f: F; token: string }) {
  const t = useT();
  const { busy, run } = useAction();
  const [r, setR] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [done, setDone] = useState<{ reviewUrl: string | null } | null>(null);
  if (done || f.submitted) return <Thanks url={done?.reviewUrl ?? f.reviewUrl} name={f.outlet.name} />;
  const put = (k: string) => (n: number) => setR({ ...r, [k]: n });
  return (
    <form className="space-y-5" onSubmit={async (e) => {
      e.preventDefault();
      const x = await run(() => api<{ reviewUrl: string | null }>(`/public/feedback/${token}`, 'POST', { overall: r.overall, staff: r.staff, cleanliness: r.cleanliness, comment, items: f.items.filter((i) => r[i.id]).map((i) => ({ id: i.id, rating: r[i.id] })) }));
      if (x) setDone(x);
    }}>
      <h1 className="text-2xl font-bold">{t('How was your meal at {name}?', { name: f.outlet.name })}</h1>
      <section className="rounded-xl border border-line bg-white px-4 py-1"><h2 className="pt-3 text-lg font-bold">{t('What you ate')}</h2>{f.items.map((i) => <Stars key={i.id} label={i.name} value={r[i.id] ?? 0} set={put(i.id)} />)}</section>
      <section className="rounded-xl border border-line bg-white px-4 py-1"><h2 className="pt-3 text-lg font-bold">{t('Your visit')}</h2><Stars required label={t('Overall')} value={r.overall ?? 0} set={put('overall')} /><Stars label={t('Service')} value={r.staff ?? 0} set={put('staff')} /><Stars label={t('Cleanliness')} value={r.cleanliness ?? 0} set={put('cleanliness')} /></section>
      <Textarea label={t('Anything you want to tell us?')} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!r.overall}>{t('Send feedback')}</Button>
    </form>
  );
}
export default function FeedbackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const q = useApi<F>(`/public/feedback/${token}`);
  return <main className="mx-auto max-w-lg p-4 py-6"><Load q={q}>{(f) => <Form f={f} token={token} />}</Load></main>;
}
