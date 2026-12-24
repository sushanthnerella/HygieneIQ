'use client';
import { Button, Card, Input, PageHead, formData, useAction } from '@/components/ui';
import { HttpError, profile } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';

export default function MovePage() {
  const t = useT();
  const me = useMe();
  const { busy, run } = useAction();
  return <><PageHead title={t('Move or copy your restaurant')} sub={t('Download everything in one locked file, then open it on the computer in your restaurant.')} />
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={t('1. Download the file')}><form className="space-y-4" onSubmit={(e) => { const f = formData(e); void run(async () => {
        const r = await fetch('/api/portability/export', { method: 'POST', headers: { 'x-hiq': profile(), 'content-type': 'application/json' }, body: JSON.stringify(f) });
        if (!r.ok) throw new HttpError((await r.json()).error, r.status, '');
        const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = r.headers.get('content-disposition')?.match(/filename="(.+)"/)?.[1] ?? 'hygieneiq.hiq'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }, t('File downloaded')); }}>
        <Input label={t('Passphrase')} name="passphrase" type="password" autoComplete="new-password" minLength={10} required hint={t('At least 10 characters. Without it nobody can open the file, not even us.')} /><Button type="submit" busy={busy}>{t('Download restaurant file')}</Button></form>
        <p className="mt-4 text-sm text-muted">{t('Includes the menu, tables, printed QR codes, staff, stock, food-safety papers, bills, photos and history.')}</p></Card>
      <Card title={t('2. Open it on the restaurant’s computer')}><ol className="list-decimal space-y-2 pl-5"><li>{t('Install HygieneIQ on the computer.')}</li><li>{t('Copy the file to it.')}</li><li>{t('Run this command and type the passphrase:')}<pre className="mt-1 overflow-x-auto rounded-lg bg-ink p-3 text-sm text-white">bash scripts/import-tenant.sh hygieneiq.hiq</pre></li></ol><p className="mt-4 text-sm text-muted">{t('After moving, take orders on one system only. The two copies do not sync.')}{me.mode === 'cloud' && ` ${t('Your QR codes stay valid, but they must open the new address. Print the sheet again on the local computer.')}`}</p></Card>
    </div></>;
}
