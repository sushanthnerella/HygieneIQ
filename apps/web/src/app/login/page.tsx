'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Input, formData, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { LANGS, useI18n } from '@/lib/i18n';
import { homeFor } from '@/lib/me';


export default function Login() {
  const { t, lang, setLang } = useI18n();
  const { busy, run } = useAction();
  const [mode, setMode] = useState<'phone' | 'code' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [hint, setHint] = useState('');
  const [texted, setTexted] = useState(true);
  const opt = useApi<{ signup: boolean }>('/auth/options');
  const go = (r?: { role: string | null }) => { if (r) location.href = homeFor(r.role); };
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm">
        <Link href="/" className="text-xl font-bold text-bottle">HygieneIQ</Link>
        <div className="mt-4 rounded-2xl border border-line bg-white p-6">
          <h1 className="mb-5 text-2xl font-bold">{t('Sign in')}</h1>
          {mode === 'phone' && (
            <form className="space-y-4" onSubmit={async (e) => {
              const d = formData(e);
              const r = await run(() => api<{ demoCode?: string; texted: boolean }>('/auth/otp/request', 'POST', d));
              if (r) { setPhone(d.phone); setHint(r.demoCode ?? ''); setTexted(r.texted); setMode('code'); }
            }}>
              <Input label={t('Mobile number')} name="phone" type="tel" autoComplete="tel" inputMode="tel" required autoFocus placeholder="98480 22338" />
              <Button type="submit" busy={busy} className="w-full">{t('Send code')}</Button>
              <Button tone="ghost" className="w-full" onClick={() => setMode('email')}>{t('Use email and password')}</Button>
            </form>
          )}
          {mode === 'code' && (
            <form className="space-y-4" onSubmit={async (e) => { const d = formData(e); go(await run(() => api<{ role: string }>('/auth/otp/verify', 'POST', { phone, code: d.code }))); }}>
              <Input label={t('6-digit code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus
                hint={hint ? t('Demo mode: the code is {code}', { code: hint }) : texted ? t('We sent a code if this number has an account. No SMS? Your manager can show you a login code from the Staff page.') : t('Ask your manager to open Staff, press Login code next to your name, and read it to you.')} />
              <Button type="submit" busy={busy} className="w-full">{t('Sign in')}</Button>
              <Button tone="ghost" className="w-full" onClick={() => setMode('phone')}>{t('Change number')}</Button>
            </form>
          )}
          {mode === 'email' && (
            <form className="space-y-4" onSubmit={async (e) => { const d = formData(e); go(await run(() => api<{ role: string }>('/auth/login', 'POST', d))); }}>
              <Input label={t('Email')} name="email" type="email" autoComplete="email" required autoFocus />
              <Input label={t('Password')} name="password" type="password" autoComplete="current-password" required />
              <Button type="submit" busy={busy} className="w-full">{t('Sign in')}</Button>
              <p className="text-center"><Link className="inline-flex min-h-11 items-center font-semibold text-leaf underline" href="/recover">{t('Forgot your password?')}</Link></p>
              <Button tone="ghost" className="w-full" onClick={() => setMode('phone')}>{t('Use mobile number')}</Button>
            </form>
          )}
        </div>
        {opt.data?.signup && <p className="mt-4 text-center">{t('New here?')} <Link className="inline-flex min-h-11 items-center font-semibold text-leaf underline" href="/signup">{t('Add your restaurant')}</Link></p>}
        <div className="mt-4 flex justify-center gap-1">
          {LANGS.map((l) => <button key={l.key} type="button" aria-pressed={lang === l.key} onClick={() => setLang(l.key)} className={`min-h-11 rounded-lg px-3 ${lang === l.key ? 'font-bold text-leaf-dark' : 'text-muted'}`}>{l.label}</button>)}
        </div>
      </div>
    </main>
  );
}
