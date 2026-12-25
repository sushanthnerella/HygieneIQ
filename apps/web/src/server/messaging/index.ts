import type { Lang } from '@/lib/i18n';
import { singular } from '@/lib/plural';
import type { Ctx } from '../ctx';
import { prisma } from '../db';
import { publish } from '../bus';
import { isPaused } from '../breaker';
import { withLock } from '../kv';
import { adapterFor, connected, online, type Channel } from './adapters';
import { TEMPLATES, fill, type MessageType } from './templates';

export interface Outgoing {
  channel: Channel; type: MessageType; to: string; toName?: string; lang?: Lang; vars: Record<string, string | number>; link?: string; payload?: Record<string, unknown>;
}
const MAX_ATTEMPTS = 5;
export const normalPhone = (p: string) => p.replace(/[\s-]/g, '');

/** Writes to the outbox. Delivery happens after the transaction commits, in dispatchDue. */
export async function sendMessage(c: Ctx, m: Outgoing) {
  const lang = m.lang ?? 'en';
  const marketing = m.type === 'marketing';
  if (marketing) {
    const cu = await c.db.customer.findFirst({ where: { phone: m.to } });
    if (!cu?.consentMarketing) return null; // opted-in customers only, checked at the last moment
  }
  const tpl = await c.db.messageTemplate.findFirst({ where: { type: m.type, lang } });
  const text = fill(tpl?.body ?? TEMPLATES[m.type][lang], m.vars);
  const row = await c.db.message.create({
    data: {
      outletId: c.outletId, channel: m.channel, type: m.type, category: marketing ? 'marketing' : 'transactional', recipient: m.to, recipientName: m.toName ?? '', lang,
      template: `${m.type}.${lang}`, body: lang === 'en' ? singular(text) : text, link: m.link ?? '', payload: { ...m.payload, vars: m.vars }, createdAt: c.now(),
    },
  });
  c.emit({ type: 'message' });
  return row;
}

let running: Promise<number> | null = null;
/** Sends everything waiting. Only one run at a time, so a message cannot go out twice. */
export function dispatchDue(): Promise<number> {
  return (running ??= withLock('messages', dispatch).then((n) => n ?? 0).finally(() => { running = null; }));
}
async function dispatch(): Promise<number> {
  const due = await prisma.message.findMany({
    where: { OR: [{ status: 'queued' }, { status: 'pending_network' }, { status: 'retry', nextAttemptAt: { lte: new Date() } }] }, orderBy: { createdAt: 'asc' }, take: 50,
  });
  if (!due.length) return 0;
  const up = await online();
  let sent = 0;
  const touched = new Set<string>();
  for (const m of due) {
    // Say so plainly instead of marking it sent: nobody received it.
    if (!connected(m.channel)) { await prisma.message.update({ where: { id: m.id }, data: { status: 'not_connected', error: 'This service is not connected' } }); touched.add(m.outletId); continue; }
    if (!up && m.channel !== 'push') {
      if (m.status !== 'pending_network') { await prisma.message.update({ where: { id: m.id }, data: { status: 'pending_network' } }); touched.add(m.outletId); }
      continue;
    }
    if (m.category === 'marketing') {
      const cu = await prisma.customer.findUnique({ where: { outletId_phone: { outletId: m.outletId, phone: m.recipient } } });
      if (!cu?.consentMarketing) { await prisma.message.update({ where: { id: m.id }, data: { status: 'skipped', error: 'Customer opted out' } }); touched.add(m.outletId); continue; }
    }
    const a = adapterFor(m.channel);
    try {
      const tpl = await prisma.messageTemplate.findUnique({ where: { outletId_type_lang: { outletId: m.outletId, type: m.type, lang: m.lang } } });
      const { ref } = await a.send(m, tpl?.waTemplateId ?? '');
      await prisma.message.update({ where: { id: m.id }, data: { status: 'sent', provider: a.name, providerRef: ref, sentAt: new Date(), attempts: { increment: 1 }, error: '' } });
      sent++;
    } catch (e) {
      // Not this message's fault: wait for the service without using up its tries.
      if (isPaused(e)) { await prisma.message.update({ where: { id: m.id }, data: { status: 'retry', nextAttemptAt: new Date(Date.now() + 60_000), error: (e as Error).message } }); touched.add(m.outletId); continue; }
      const n = m.attempts + 1;
      await prisma.message.update({
        where: { id: m.id },
        data: { status: n >= MAX_ATTEMPTS ? 'failed' : 'retry', provider: a.name, attempts: n, error: String(e instanceof Error ? e.message : e).slice(0, 300), nextAttemptAt: new Date(Date.now() + 15_000 * 4 ** (n - 1)) },
      });
    }
    touched.add(m.outletId);
  }
  touched.forEach((o) => publish(o, { type: 'message' }));
  return sent;
}

const STOP = /^(stop|unsubscribe|opt-?out|बंद|ఆపు|ఆపండి)$/i;
/** A short message that starts with or is about stopping: "STOP ALL", "please stop", "opt out". When unsure, stop. */
export function isStop(text: string): boolean {
  const w = text.trim().replace(/opt out/i, 'optout').split(/[\s.,!]+/).filter(Boolean);
  return (w.length <= 5 && STOP.test(w[0] ?? '')) || (w.length <= 3 && w.some((x) => STOP.test(x)));
}
/** "STOP" from a customer switches marketing off at once; transactional messages (bills) continue. */
export async function handleInbound(c: Ctx, from: string, text: string) {
  if (!isStop(text)) return { optedOut: false };
  const r = await c.db.customer.updateMany({ where: { phone: normalPhone(from) }, data: { consentMarketing: false, optedOutAt: c.now() } });
  if (r.count) await c.audit('consent.opt_out', 'Customer', normalPhone(from));
  return { optedOut: r.count > 0 };
}
