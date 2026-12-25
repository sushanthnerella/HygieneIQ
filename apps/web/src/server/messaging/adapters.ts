import net from 'node:net';
import type { Message } from '@prisma/client';
import { guarded, Outage } from '../breaker';
import { env } from '../env';

export type Channel = 'whatsapp' | 'sms' | 'voice_call' | 'push';
export interface MessageAdapter { name: string; send(m: Message, waTemplateId: string): Promise<{ ref: string }>; }

/** Default: the message is only written to the outbox screen. Nothing leaves the building. */
export class MockAdapter implements MessageAdapter {
  name = 'mock';
  async send(m: Message) { return { ref: `mock-${m.id}` }; }
}
/** Meta WhatsApp Business Cloud API. Business-initiated messages need an approved template. */
export class WhatsAppCloudAdapter implements MessageAdapter {
  name = 'whatsapp_cloud';
  constructor(private o: { token: string; phoneId: string; base?: string }) {}
  send(m: Message, waTemplateId: string) { return guarded('WhatsApp', () => this.post(m, waTemplateId)); }
  private async post(m: Message, waTemplateId: string) {
    const to = m.recipient.replace('+', '');
    const vars = Object.values((m.payload as { vars?: Record<string, unknown> }).vars ?? {});
    const content = waTemplateId
      ? { type: 'template', template: { name: waTemplateId, language: { code: m.lang }, components: [{ type: 'body', parameters: vars.map((v) => ({ type: 'text', text: String(v) })) }] } }
      : { type: 'text', text: { body: m.body } };
    const res = await fetch(`${this.o.base ?? 'https://graph.facebook.com/v21.0'}/${this.o.phoneId}/messages`, {
      method: 'POST', headers: { authorization: `Bearer ${this.o.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...content }), signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 500) throw new Outage(`WhatsApp answered ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message: string } };
    if (!res.ok) throw new Error(body.error?.message ?? `WhatsApp answered ${res.status}`);
    return { ref: body.messages?.[0]?.id ?? '' };
  }
}
export function adapterFor(channel: string): MessageAdapter {
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phoneId, WHATSAPP_API_BASE: base } = process.env;
  if (channel === 'whatsapp' && token && phoneId) return new WhatsAppCloudAdapter({ token, phoneId, base });
  return new MockAdapter(); // SMS and voice providers are still an open decision (PRD §20.2)
}

/** On the demo everything counts as connected, because the outbox stands in for it. */
export const connected = (channel: string) => env.demo || channel === 'push' || adapterFor(channel).name !== 'mock';
export const whatsappOn = () => connected('whatsapp');
/** No SMS provider is built in yet (PRD §20.2), so outside the demo nobody can be texted a login code. */
export const canTextCodes = () => connected('sms');

/** Local installs check for internet before sending; cloud servers are assumed online. */
export async function online(): Promise<boolean> {
  if (env.mode === 'cloud') return true;
  const [host, port] = (process.env.NETWORK_PROBE || '1.1.1.1:443').split(':');
  return new Promise((ok) => {
    const s = net.connect({ host, port: Number(port), timeout: 1500 });
    const done = (v: boolean) => { s.destroy(); ok(v); };
    s.once('connect', () => done(true)).once('error', () => done(false)).once('timeout', () => done(false));
  });
}
