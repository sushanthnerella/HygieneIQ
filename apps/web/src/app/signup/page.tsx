'use client';
import Link from 'next/link';
import { useState } from 'react';
import { RecoveryCode } from '@/components/recovery';
import { Button, Check, ErrorNote, Input, Loading, formData, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';

export default function Signup() {
  const t = useT();
  const { busy, run } = useAction();
  const o = useApi<{ signup: boolean; byPhone: boolean }>('/auth/options');
  const [phone, setPhone] = useState('');
  const [hint, setHint] = useState('');
  const [code, setCode] = useState('');
  const start = () => { location.href = '/app/setup'; };
  if (!o.data) return o.error ? <main className="p-6"><ErrorNote error={o.error} retry={o.reload} /></main> : <Loading />;
  const byPhone = o.data.byPhone;
  return (
    <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-md">
      <Link href="/" className="text-xl font-bold text-bottle">HygieneIQ</Link>
      <div className="mt-4 rounded-2xl border border-line bg-white p-6">
        {!o.data.signup ? <><h1 className="text-2xl font-bold">{t('Sign-up is closed here')}</h1><p className="mt-3">{t('Ask the people who run this server to add your restaurant.')}</p></>
        : code ? <RecoveryCode code={code} done={start} label={t('Open my restaurant')} />
        : !phone ? <form className="space-y-4" onSubmit={async (e) => {
          const f = formData(e);
          const r = await run(async () => {
            const s = await api<{ signedIn: boolean; recoveryCode?: string }>('/auth/signup', 'POST', { restaurantName: f.restaurantName, ownerName: f.ownerName, phone: f.phone, sampleData: !!f.sampleData, ...(byPhone ? {} : { email: f.email, password: f.password }) });
            return { ...s, demoCode: s.signedIn ? undefined : (await api<{ demoCode?: string }>('/auth/otp/request', 'POST', { phone: f.phone })).demoCode };
          });
          if (r?.recoveryCode) setCode(r.recoveryCode);
          else if (r) { setHint(r.demoCode ?? ''); setPhone(f.phone); }
        }}>
          <h1 className="text-2xl font-bold">{t('Add your restaurant')}</h1>
          <Input label={t('Restaurant name')} name="restaurantName" required autoFocus /><Input label={t('Your name')} name="ownerName" required autoComplete="name" /><Input label={t('Mobile number')} name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
          {!byPhone && <><Input label={t('Email')} name="email" type="email" autoComplete="email" required hint={t('You sign in with this')} /><Input label={t('Password')} name="password" type="password" autoComplete="new-password" minLength={10} required hint={t('At least 10 characters')} /></>}
          <Check name="sampleData" label={t('Start with sample menu & tables')} /><p className="text-sm text-muted">{t('Handy for trying things out. You can edit or remove everything.')}</p>
          <Button type="submit" size="lg" className="w-full" busy={busy}>{t('Create restaurant')}</Button>
          <p className="text-center text-sm">{t('Already have an account?')} <Link className="font-semibold text-leaf underline" href="/login">{t('Sign in')}</Link></p>
          <p className="text-center text-sm"><Link className="font-semibold text-leaf underline" href="/guide">{t('Read the guide first')}</Link></p>
        </form> : <form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/auth/otp/verify', 'POST', { phone, code: f.code }))) start(); }}>
          <h1 className="text-2xl font-bold">{t('Confirm your number')}</h1>
          <Input label={t('6-digit code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus hint={hint ? t('Demo mode: the code is {code}', { code: hint }) : t('We sent it to {phone}', { phone })} />
          <Button type="submit" size="lg" className="w-full" busy={busy}>{t('Open my restaurant')}</Button></form>}
      </div></div></main>
  );
}
