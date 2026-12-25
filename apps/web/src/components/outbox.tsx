'use client';
import { useState } from 'react';
import { api, usePages } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { formatDateTime } from '@/lib/time';
import { Badge, Button, Empty, Load, More, cx, useAction, type Tone } from './ui';

interface Msg { id: string; channel: string; type: string; recipient: string; recipientName: string; template: string; body: string; link: string; payload: unknown; status: string; error: string; provider: string; createdAt: string }
const CH: Record<string, string> = { whatsapp: 'WhatsApp', sms: 'SMS', voice_call: 'Phone call', push: 'App alert' };
const ST: Record<string, [string, Tone]> = { sent: ['Sent', 'green'], queued: ['Waiting', 'grey'], pending_network: ['Waiting for internet', 'amber'], retry: ['Trying again', 'amber'], failed: ['Failed', 'red'], skipped: ['Skipped', 'grey'], not_connected: ['Not sent', 'red'] };
export function Outbox({ compact }: { compact?: boolean }) {
  const t = useT();
  const tz = useMe().outlet!.timezone;
  const [ch, setCh] = useState('');
  const q = usePages<Msg>(`/messages${ch ? `?channel=${ch}` : ''}`, 'messages', 'message');
  const { run } = useAction();
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">{['', ...Object.keys(CH)].map((k) => <button key={k} type="button" aria-pressed={ch === k} onClick={() => setCh(k)} className={cx('min-h-10 rounded-full border px-4 font-medium', ch === k ? 'border-leaf bg-leaf text-white' : 'border-line bg-white')}>{k ? t(CH[k]) : t('All')}</button>)}</div>
      <Load q={q}>{(d) => d.rows.length ? <ul className={cx('divide-y divide-line rounded-xl border border-line bg-white', compact && 'max-h-[70dvh] overflow-y-auto')}>{d.rows.map((m) => (
        <li key={m.id} className="space-y-1 p-4" data-channel={m.channel} data-type={m.type}>
          <p className="flex flex-wrap items-center gap-2"><strong>{t(CH[m.channel])}</strong><span>{m.recipientName} {m.recipient}</span><Badge tone={ST[m.status][1]}>{t(ST[m.status][0])}</Badge>{m.provider === 'mock' && <Badge>{t('Simulated')}</Badge>}</p>
          <p className="break-words whitespace-pre-line">{m.body}</p>{m.error && <p className="text-sm text-chilli">{m.error}</p>}
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted"><span>{formatDateTime(new Date(m.createdAt), tz)}</span><span>{m.template}</span>{m.link && <a className="min-h-9 content-center font-semibold text-leaf underline" target="_blank" href={m.link}>{t('Open link')}</a>}{m.status === 'failed' && <Button size="sm" tone="plain" onClick={async () => { await run(() => api(`/messages/${m.id}/retry`, 'POST')); q.reload(); }}>{t('Try again')}</Button>}
            <details><summary className="cursor-pointer">{t('Details')}</summary><pre className="overflow-x-auto text-xs">{JSON.stringify(m.payload, null, 2)}</pre></details></div>
        </li>))}</ul> : <Empty>{t('Nothing sent yet.')}</Empty>}</Load><More q={q} />
    </div>
  );
}
