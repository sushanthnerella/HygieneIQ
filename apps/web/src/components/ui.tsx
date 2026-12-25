'use client';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { HttpError } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { btn, cx } from './ui-classes';

export { btn, cx };

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'plain' | 'danger' | 'warn' | 'ghost'; size?: 'sm' | 'md' | 'lg'; busy?: boolean };
export function Button({ tone = 'primary', size = 'md', busy, className, disabled, type = 'button', ...p }: BtnProps) {
  return <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={cx(btn(tone, size), className)} {...p} />;
}
export function Card({ title, action, children, className }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-line bg-white p-4 sm:p-5', className)}>
      {(title || action) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>{sub && <p className="mt-1 max-w-[65ch] text-muted">{sub}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
const control = 'w-full min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-ink placeholder:text-muted/70';
export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return <div className="space-y-1"><label htmlFor={id} className="block text-sm font-medium">{label}</label>{children(id)}{hint && <p className="text-sm text-muted">{hint}</p>}</div>;
}
export function Input({ label, hint, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <input id={id} className={cx(control, className)} {...p} />}</Field>;
}
export function Textarea({ label, hint, className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <textarea id={id} rows={3} className={cx(control, className)} {...p} />}</Field>;
}
export function Select({ label, hint, className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} className={cx(control, className)} {...p}>{children}</select>}</Field>;
}
export function Check({ label, className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: React.ReactNode }) {
  return <label className={cx('flex min-h-11 cursor-pointer items-center gap-3', className)}><input type="checkbox" className="size-5 shrink-0 accent-leaf" {...p} /><span>{label}</span></label>;
}
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'plum' | 'grey';
const badge: Record<Tone, string> = {
  green: 'bg-mint text-leaf-dark', amber: 'bg-turmeric-soft text-turmeric-ink', red: 'bg-chilli-soft text-chilli', blue: 'bg-tide-soft text-tide', plum: 'bg-plum-soft text-plum', grey: 'bg-page text-muted border border-line',
};
export function Badge({ tone = 'grey', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-medium whitespace-nowrap', badge[tone])}>{children}</span>;
}
export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'red' | 'amber' }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={cx('num mt-1 text-2xl font-bold', tone === 'red' && 'text-chilli', tone === 'amber' && 'text-turmeric-ink')}>{value}</p>
      {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
    </div>
  );
}
export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-8 text-center text-muted"><p>{children}</p>{action && <div className="mt-4">{action}</div>}</div>;
}
/** Grey shapes about the size of what is coming, so the page does not look empty and does not jump when it arrives. */
export function Loading({ shape = 'page' }: { shape?: 'page' | 'menu' }) {
  const t = useT();
  const bar = (w: string, h = 'h-4') => <div className={cx('shimmer rounded', h, w)} />;
  return <div role="status" className={cx(shape === 'menu' ? 'mx-auto min-h-dvh max-w-xl' : 'min-h-[70dvh]')}><span className="sr-only">{t('Loading…')}</span><div aria-hidden>
    {shape === 'menu' ? <><div className="h-[8.6rem] bg-bottle" /><div className="space-y-3 p-4"><div className="shimmer h-13 rounded-lg" /><div className="shimmer h-11 rounded-lg" />{[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-4 py-3"><div className="flex-1 space-y-2 pt-1">{bar('w-1/2', 'h-5')}{bar('w-1/4')}{bar('w-5/6')}</div><div className="shimmer size-24 rounded-xl" /></div>)}</div></>
      : <div className="space-y-5 p-1"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-24 rounded-xl" />)}</div><div className="space-y-3 rounded-xl border border-line bg-white p-5">{bar('w-1/3', 'h-6')}{[0, 1, 2, 3, 4].map((i) => <div key={i}>{bar(i % 2 ? 'w-full' : 'w-11/12')}</div>)}</div></div>}
  </div></div>;
}
export function More({ q }: { q: { data?: { next: string | null }; busy: boolean; more(): void } }) {
  const t = useT();
  return q.data?.next ? <div className="mt-4 text-center"><Button tone="plain" busy={q.busy} onClick={q.more}>{t('Show older')}</Button></div> : null;
}
export function ErrorNote({ error, retry }: { error: Error; retry?: () => void }) {
  const t = useT();
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-chilli-soft p-4 text-chilli"><span>{t(error.message)}</span>{retry && <Button size="sm" tone="plain" onClick={retry}>{t('Try again')}</Button>}</div>;
}
/** Standard states for a useApi result. */
export function Load<T>({ q, children }: { q: { data?: T; error?: Error; reload(): void }; children: (d: T) => React.ReactNode }) {
  if (q.data) return <>{children(q.data)}</>;
  if (q.error) return <ErrorNote error={q.error} retry={q.reload} />;
  return <Loading />;
}
export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: string }[]; value: K; onChange(k: K): void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((x) => <button key={x.key} role="tab" type="button" aria-selected={x.key === value} onClick={() => onChange(x.key)}
        className={cx('min-h-11 border-b-3 px-4 font-medium whitespace-nowrap', x.key === value ? 'border-leaf text-leaf-dark' : 'border-transparent text-muted hover:text-ink')}>{x.label}</button>)}
    </div>
  );
}
export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: React.ReactNode; wide?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cx('m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl p-0 backdrop:bg-ink/50', wide ? 'max-w-3xl' : 'max-w-lg')}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="grid size-11 place-items-center rounded-lg text-2xl leading-none text-muted hover:bg-page">×</button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
export function Table({ head, children, right = [] }: { head: string[]; children: React.ReactNode; right?: number[] }) {
  return (
    <div className="overflow-x-auto"><table className="num w-full text-left">
      <thead><tr className="border-b border-line text-sm text-muted">{head.map((h, i) => <th key={i} className={cx('px-2 py-2 font-medium first:pl-0 last:pr-0', right.includes(i) && 'text-right')}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-line [&_td]:px-2 [&_td]:py-2.5 [&_td:first-child]:pl-0 [&_td:last-child]:pr-0">{children}</tbody>
    </table></div>
  );
}

// ---------- Toasts and actions ----------
type Toast = { id: number; text: string; bad?: boolean };
const ToastCtx = createContext<(text: string, bad?: boolean) => void>(() => {});
export function Toaster({ children }: { children: React.ReactNode }) {
  const [list, set] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, isBad?: boolean) => {
    const id = ++n.current;
    set((l) => [...l.slice(-2), { id, text, bad: isBad }]);
    setTimeout(() => set((l) => l.filter((x) => x.id !== id)), isBad ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>{children}
      <div aria-live="polite" popover="manual" ref={(e) => { if (e && list.length) { try { e.hidePopover(); } catch { /* not shown yet */ } e.showPopover(); } }}
        className="fixed inset-x-0 top-auto bottom-4 m-auto flex w-full max-w-md flex-col gap-2 overflow-visible bg-transparent px-4 pointer-events-none">
        {list.map((x) => <div key={x.id} role={x.bad ? 'alert' : 'status'} className={cx('rounded-lg px-4 py-3 font-medium text-white shadow-lg', x.bad ? 'bg-chilli' : 'bg-bottle')}>{x.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
/** Runs a request with a busy flag; shows the server's message if it fails. Resolves to undefined on failure. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const t = useT();
  const run = useCallback(async <R,>(fn: () => Promise<R>, done?: string): Promise<R | undefined> => {
    setBusy(true);
    try { const r = await fn(); if (done) toast(done); return r; }
    catch (e) { toast(t(e instanceof HttpError ? e.message : 'Something went wrong. Try again.'), true); if (!(e instanceof HttpError)) console.error(e); return undefined; }
    finally { setBusy(false); }
  }, [toast, t]);
  return { busy, run };
}
export const formData = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };
