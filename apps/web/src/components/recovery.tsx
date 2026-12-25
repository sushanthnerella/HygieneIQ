'use client';
import { useState } from 'react';
import { Button, Check } from './ui';
import { useT } from '@/lib/i18n';

/** Shown once. Without email or SMS, this code is the only way back in, so it is worth one extra tap. */
export function RecoveryCode({ code, done, label }: { code: string; done(): void; label: string }) {
  const t = useT();
  const [kept, setKept] = useState(false);
  const [copied, setCopied] = useState(false);
  const file = `data:text/plain;charset=utf-8,${encodeURIComponent(`HygieneIQ recovery code\n\n${code}\n\n${typeof location === 'undefined' ? '' : location.origin}/recover\n`)}`;
  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold">{t('Keep your recovery code')}</h2>
      <p>{t('If you forget your password, this code lets you back in. We cannot show it again. Write it down or save the file, and do not share it.')}</p>
      <p className="num rounded-lg bg-mint p-4 text-center text-xl font-bold tracking-wide break-all" data-testid="recovery-code">{code}</p>
      <div className="flex flex-wrap gap-2">
        <Button tone="plain" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined)}>{copied ? t('Copied') : t('Copy code')}</Button>
        <a className="inline-flex min-h-11 items-center rounded-lg px-4 font-semibold text-leaf underline" href={file} download="hygieneiq-recovery-code.txt">{t('Save as a file')}</a>
      </div>
      <Check label={t('I have saved my recovery code')} checked={kept} onChange={(e) => setKept(e.target.checked)} />
      <Button size="lg" className="w-full" disabled={!kept} onClick={done}>{label}</Button>
    </div>
  );
}
