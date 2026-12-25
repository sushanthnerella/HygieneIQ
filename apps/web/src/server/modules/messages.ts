import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { open, staff } from '../api/router';
import { pageArgs, paged } from '../api/page';
import { prisma } from '../db';
import { safeEqual } from '../crypto';
import { ctxFor } from '../ctx';
import { forbidden } from '../errors';
import { dispatchDue, handleInbound } from '../messaging';
import { TEMPLATES } from '../messaging/templates';
import { CASH, MANAGE } from '../roles';
import { zPhone, zText } from '../validate';
import { setOtpSender } from './auth';
import { onProvision } from './provision';

onProvision(async (c) => {
  await c.db.messageTemplate.createMany({ data: Object.entries(TEMPLATES).flatMap(([type, langs]) => Object.entries(langs).map(([lang, body]) => ({ outletId: c.outletId, type, lang, body }))) });
});
/** Login codes go to the person, never into the outbox text where a colleague could read them. */
setOtpSender(async (phone) => {
  const m = await prisma.membership.findFirst({ where: { user: { phone }, active: true } });
  if (!m) return;
  const c = await ctxFor(m.outletId);
  await c.db.message.create({ data: { outletId: m.outletId, channel: 'sms', type: 'login_code', recipient: phone, template: 'login_code.en', body: 'Your HygieneIQ code is ••••••. It works for 10 minutes.', payload: {}, status: 'sent', sentAt: c.now(), createdAt: c.now() } });
  c.emit({ type: 'message' });
});
staff('GET /messages', CASH, {}, async ({ ctx, query }) => {
  const channel = query.get('channel');
  const { rows, next } = paged(await ctx.db.message.findMany({ where: channel ? { channel } : {}, ...pageArgs(query) }));
  return { messages: rows, next };
});
staff('POST /messages/:id/retry', MANAGE, {}, async ({ ctx, params }) => {
  await ctx.db.message.update({ where: { id: params.id, status: 'failed' }, data: { status: 'queued', attempts: 0 } });
  void dispatchDue();
});
staff('GET /message-templates', MANAGE, {}, async ({ ctx }) => ({ templates: await ctx.db.messageTemplate.findMany({ orderBy: [{ type: 'asc' }, { lang: 'asc' }] }) }));
staff('PATCH /message-templates/:id', MANAGE, { body: z.object({ body: z.string().trim().min(1).max(1000), waTemplateId: zText(100).optional() }) }, ({ ctx, params, body }) => ctx.db.messageTemplate.update({ where: { id: params.id }, data: body }));
/** Demo: pretend a customer replied on WhatsApp. */
staff('POST /messages/simulate-inbound', MANAGE, { body: z.object({ from: zPhone, text: zText(500) }) }, ({ ctx, body }) => {
  if (!ctx.outlet.isDemo && process.env.NODE_ENV !== 'test') throw forbidden('Only available in the demo restaurant');
  return handleInbound(ctx, body.from, body.text);
});

/** Meta webhook: verification handshake, then signed inbound messages. A STOP applies at every outlet the number belongs to. */
open('GET /webhooks/whatsapp', 'public', {}, ({ query }) => {
  const want = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!want || !safeEqual(query.get('hub.verify_token') ?? '', want)) throw forbidden();
  return new Response(query.get('hub.challenge') ?? '');
});
open('POST /webhooks/whatsapp', 'public', {}, async ({ req, body }) => {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const raw = body as unknown as string;
  if (!secret || !safeEqual(req.headers.get('x-hub-signature-256') ?? '', `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`)) throw forbidden('Bad signature');
  type Hook = { entry?: { changes?: { value?: { messages?: { from: string; text?: { body: string } }[] } }[] }[] };
  for (const m of ((JSON.parse(raw) as Hook).entry ?? []).flatMap((e) => e.changes ?? []).flatMap((x) => x.value?.messages ?? [])) {
    const phone = `+${m.from}`;
    for (const cu of await prisma.customer.findMany({ where: { phone } })) await handleInbound(await ctxFor(cu.outletId), phone, m.text?.body ?? '');
  }
});
