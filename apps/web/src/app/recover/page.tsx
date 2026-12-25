'use client';
import Link from 'next/link';
import { useState } from 'react';
import { RecoveryCode } from '@/components/recovery';
import { Button, Input, formData, useAction } from '@/components/ui';
import { api } from '@/lib/client';
import { useT } from '@/lib/i18n';

export default function Recover() {
  const t = useT();
  const { busy, run } = useAction();
  const [code, setCode] = useState('');
  return (
    <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-md">
      <Link href="/" className="text-xl font-bold text-bottle">HygieneIQ</Link>
      <div className="mt-4 rounded-2xl border border-line bg-white p-6">
        {code ? <RecoveryCode code={code} done={() => { location.href = '/app'; }} label={t('Open my restaurant')} /> : /* method: if someone presses the button before the page is ready, a plain form would put the password in the address. */ <form method="post" className="space-y-4" onSubmit={async (e) => { const f = formData(e); const r = await run(() => api<{ recoveryCode: string }>('/auth/recover', 'POST', f)); if (r) setCode(r.recoveryCode); }}>
          <h1 className="text-2xl font-bold">{t('Set a new password')}</h1>
          <Input label={t('Email')} name="email" type="email" autoComplete="email" required autoFocus />
          <Input label={t('Recovery code')} name="code" autoComplete="off" required hint={t('The 20 letters and digits you saved when you signed up')} />
          <Input label={t('New password')} name="password" type="password" autoComplete="new-password" minLength={10} required hint={t('At least 10 characters')} />
          <Button type="submit" size="lg" className="w-full" busy={busy}>{t('Save and sign in')}</Button>
          <p className="text-center text-sm"><Link className="font-semibold text-leaf underline" href="/login">{t('Back to sign in')}</Link></p>
        </form>}
      </div></div></main>
  );
}
