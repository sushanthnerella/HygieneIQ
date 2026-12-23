'use client';
import { useState } from 'react';
import { Outbox } from '@/components/outbox';
import { Button, Card, Load, PageHead, Tabs, Textarea, Input, formData, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';

interface Tpl { id: string; type: string; lang: string; body: string; waTemplateId: string }
function Templates() {
  const t = useT();
  const q = useApi<{ templates: Tpl[] }>('/message-templates');
  const { busy, run } = useAction();
  return <Load q={q}>{(d) => <div className="grid gap-4 lg:grid-cols-2">{d.templates.map((x) => <Card key={x.id} title={`${x.type.replaceAll('_', ' ')} (${x.lang.toUpperCase()})`}><form className="space-y-3" onSubmit={(e) => { const f = formData(e); void run(() => api(`/message-templates/${x.id}`, 'PATCH', f), t('Saved')); }}>
    <Textarea label={t('Text')} name="body" required defaultValue={x.body} hint={t('Words in {curly brackets} are filled in automatically.')} /><Input label={t('Approved WhatsApp template name')} name="waTemplateId" defaultValue={x.waTemplateId} /><Button size="sm" type="submit" busy={busy}>{t('Save')}</Button></form></Card>)}</div>}</Load>;
}
export default function MessagesPage() {
  const t = useT();
  const me = useMe();
  const [tab, setTab] = useState<'outbox' | 'templates'>('outbox');
  return <><PageHead title={t('Messages')} sub={t('Everything the system sends or would send: WhatsApp, SMS, phone calls and app alerts.')} />
    {me.role !== 'cashier' && <Tabs<'outbox' | 'templates'> tabs={[{ key: 'outbox', label: t('Outbox') }, { key: 'templates', label: t('Wording') }]} value={tab} onChange={setTab} />}{tab === 'outbox' ? <Outbox /> : <Templates />}</>;
}
