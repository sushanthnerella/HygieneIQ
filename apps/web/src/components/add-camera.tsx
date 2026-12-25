'use client';
import { useState } from 'react';
import { BRANDS, streamLink } from '@/lib/cctv';
import { api, HttpError, profile } from '@/lib/client';
import { useT } from '@/lib/i18n';
import { Badge, Button, Card, Input, Modal, Select, formData, useAction } from './ui';

export interface LinkState { computer: string; lastSeenAt: string | null; online: boolean }
const VIEWS = [['dining', 'Dining area'], ['kitchen', 'Kitchen line'], ['wash', 'Wash area, store or back door']] as const;

/** The program on the restaurant's PC: get it, see whether it is running. Only the hosted version needs it. */
export function CameraLinkCard({ link, inUse, reload }: { link: LinkState | null; inUse: boolean; reload(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const download = () => {
    if (link && !confirm(t('This makes a new copy with a new key. The copy that is running now will stop. Continue?'))) return;
    void run(async () => {
      const r = await fetch('/api/cameras/link', { method: 'POST', headers: { 'x-hiq': profile(), 'content-type': 'application/json' }, body: '{}' });
      if (!r.ok) throw new HttpError((await r.json()).error, r.status, '');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'hygieneiq-camera-link.zip'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000); reload();
    });
  };
  if (link?.online) return <Card><div className="flex flex-wrap items-center justify-between gap-3"><p><Badge tone="green">{t('Camera link: working')}</Badge> <span className="text-muted">{link.computer && t('on {pc}', { pc: link.computer })}</span></p><Button size="sm" tone="ghost" busy={busy} onClick={download}>{t('Move to another PC')}</Button></div></Card>;
  return (
    <Card title={inUse ? t('The camera link has stopped') : t('Connect the cameras you already have')}>
      <p className="max-w-[70ch] text-muted">{inUse ? t('Open the camera link on the restaurant’s PC again. If the PC was changed, download it on the new one.') : t('A small program on a PC in your restaurant reads your cameras and tells HygieneIQ which tables are busy. Nothing on your router needs to change, and the video stays in your restaurant.')}</p>
      <ol className="mt-4 list-decimal space-y-2 pl-5">
        <li>{t('On a PC that stays on and uses the same network as the cameras, open this page and download the camera link.')}</li>
        <li>{t('Unzip it, for example into Documents. On Windows, double-click START-WINDOWS.bat.')}</li>
        <li>{t('Wait about 5 minutes the first time. This page changes by itself when it is connected.')}</li>
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-3"><Button busy={busy} onClick={download}>{link ? t('Download again') : t('Download the camera link')}</Button><a className="min-h-11 content-center font-medium text-leaf underline" href="/guide#cctv">{t('Step-by-step guide')}</a>
        {link && !link.online && <p role="status" className="text-muted">{t('Waiting for the PC to connect…')}</p>}</div>
    </Card>
  );
}

/** Asks what a restaurant owner knows (the brand, the recorder's password) and works out the rest. */
export function AddCamera({ viaLink, sample, close, added }: { viaLink: boolean; sample: boolean; close(): void; added(): void }) {
  const t = useT();
  const { busy, run } = useAction();
  const [brand, setBrand] = useState('cpplus');
  const [found, setFound] = useState<{ host: string; maker: string }[] | null>(null);
  const [host, setHost] = useState('');
  const b = BRANDS.find((x) => x.key === brand);
  const look = async () => { const r = await run(() => api<{ found: { host: string; maker: string }[] }>('/cameras/link/discover', 'POST')); if (r) { setFound(r.found); if (r.found.length === 1) setHost(r.found[0].host); } };
  return (
    <Modal title={t('Add camera')} onClose={close}><form className="space-y-4" onSubmit={async (e) => {
      const f = formData(e), [address, port] = host.trim().split(':');
      const body = b ? { sourceType: 'rtsp', source: streamLink({ brand, host: address, port: port ? +port : undefined, user: f.user, password: f.password, channel: +(f.channel || 1) }) } : { sourceType: brand, source: f.source };
      if (await run(() => api('/cameras', 'POST', { name: f.name, role: f.role, viaLink, ...body }), t('Camera added'))) added();
    }}>
      <Input label={t('Name')} name="name" required autoFocus placeholder={t('For example: Main hall')} /><Select label={t('What does it see?')} name="role">{VIEWS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select>
      <Select label={t('Make of the camera or recorder')} value={brand} onChange={(e) => setBrand(e.target.value)}>{BRANDS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}<option value="rtsp">{t('Another make: I have the RTSP link')}</option><option value="http">{t('Another make: I have an HTTP picture link')}</option>{sample && <option value="file">{t('Bundled sample video')}</option>}</Select>
      {b ? <>
        {viaLink && <div className="rounded-lg bg-page p-3"><Button size="sm" tone="plain" busy={busy} onClick={look}>{t('Find cameras on my network')}</Button>
          {found && (found.length ? <ul className="mt-2 space-y-1">{found.map((x) => <li key={x.host}><label className="flex min-h-11 items-center gap-3"><input type="radio" name="found" className="size-5 accent-leaf" checked={host === x.host} onChange={() => setHost(x.host)} /><span className="num">{x.host}</span><span className="text-sm text-muted">{x.maker}</span></label></li>)}</ul> : <p className="mt-2 text-sm text-muted">{t('None found. Check that the PC and the cameras use the same router, then type the address from the recorder’s network menu.')}</p>)}</div>}
        <Input label={t('Address of the recorder or camera')} value={host} onChange={(e) => setHost(e.target.value)} required placeholder="192.168.1.20" hint={viaLink ? t('On the recorder: Menu, Network. It looks like 192.168.1.20.') : undefined} />
        <div className="grid grid-cols-2 gap-3"><Input label={t('User name')} name="user" defaultValue="admin" required autoComplete="off" /><Input label={t('Password')} name="password" type="password" required autoComplete="new-password" /></div>
        <p className="-mt-2 text-sm text-muted">{t(b.where)}</p>
        {b.needsChannel && <Input label={t('Camera number on the recorder')} name="channel" type="number" min={1} max={64} defaultValue={1} hint={t('The number shown on the recorder’s screen. Use 1 for a single camera.')} />}
      </> : brand === 'file' ? <Select label={t('Video')} name="source"><option>dining-640x360.mp4</option><option>kitchen-640x480.mp4</option><option>store-night-352x288.mp4</option></Select>
        : <Input label={t('Link')} name="source" required autoComplete="off" placeholder={brand === 'rtsp' ? 'rtsp://user:password@192.168.1.20/sub' : 'http://192.168.1.20/snapshot.jpg'} hint={t('Use the substream, not the HD stream. Stored encrypted.')} />}
      <Button type="submit" size="lg" className="w-full" busy={busy}>{busy ? t('Checking the camera, up to 30 seconds…') : t('Connect and check')}</Button>
      <p className="text-sm text-muted">{t('The password is stored encrypted and is never shown again.')}</p>
    </form></Modal>
  );
}
