'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Check, Input, formData, useAction } from '@/components/ui';
import { api } from '@/lib/client';
import { useT } from '@/lib/i18n';

export default function Signup() {
  const t = useT();
  const { busy, run } = useAction();
  const [phone, setPhone] = useState('');
  const [hint, setHint] = useState('');
  return (
    <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-md">
      <Link href="/" className="text-xl font-bold text-bottle">HygieneIQ</Link>
      <div className="mt-4 rounded-2xl border border-line bg-white p-6">
        {!phone ? <form className="space-y-4" onSubmit={async (e) => {
          const f = formData(e);
          const ok = await run(async () => { await api('/auth/signup', 'POST', { restaurantName: f.restaurantName, ownerName: f.ownerName, phone: f.phone, sampleData: !!f.sampleData }); return api<{ demoCode?: string }>('/auth/otp/request', 'POST', { phone: f.phone }); });
          if (ok) { setHint(ok.demoCode ?? ''); setPhone(f.phone); }
        }}>
          <h1 className="text-2xl font-bold">{t('Add your restaurant')}</h1>
          <Input label={t('Restaurant name')} name="restaurantName" required autoFocus /><Input label={t('Your name')} name="ownerName" required autoComplete="name" /><Input label={t('Mobile number')} name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
          <Check name="sampleData" label={t('Start with sample menu & tables')} /><p className="text-sm text-muted">{t('Handy for trying things out. You can edit or remove everything.')}</p>
          <Button type="submit" size="lg" className="w-full" busy={busy}>{t('Create restaurant')}</Button>
          <p className="text-center text-sm">{t('Already have an account?')} <Link className="font-semibold text-leaf underline" href="/login">{t('Sign in')}</Link></p>
        </form> : <form className="space-y-4" onSubmit={async (e) => { const f = formData(e); if (await run(() => api('/auth/otp/verify', 'POST', { phone, code: f.code }))) location.href = '/app/setup'; }}>
          <h1 className="text-2xl font-bold">{t('Confirm your number')}</h1>
          <Input label={t('6-digit code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus hint={hint ? t('Demo mode: the code is {code}', { code: hint }) : t('We sent it to {phone}', { phone })} />
          <Button type="submit" size="lg" className="w-full" busy={busy}>{t('Open my restaurant')}</Button></form>}
      </div></div></main>
  );
}
