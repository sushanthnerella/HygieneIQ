import { z } from 'zod';
import { open, staff } from '../api/router';
import { runAi } from '../ai';
import { sentimentTask } from '../ai/tasks';
import { FallbackAIProvider } from '../ai/provider';
import { ctxFor, type Ctx } from '../ctx';
import { randomToken } from '../crypto';
import { prisma } from '../db';
import { env } from '../env';
import { log } from '../log';
import { conflict, must } from '../errors';
import { sendMessage } from '../messaging';
import { MANAGE } from '../roles';
import { zText } from '../validate';
import { raiseAlert } from './alerts';
import { paidHooks } from './billing';
import { baseUrl } from './outlet';
import { createTask } from './tasks';

/** After payment: one feedback form listing exactly the dishes on the bill. */
paidHooks.push(async (c, b) => {
  const names = new Map((await c.db.menuItem.findMany({ where: { id: { in: b.lines.map((l) => l.menuItemId) } } })).map((i) => [i.id, i.name]));
  const items = new Map(b.lines.map((l) => [l.menuItemId, names.get(l.menuItemId) ?? l.name]));
  const f = await c.db.feedback.create({
    data: { outletId: c.outletId, billId: b.id, token: randomToken(), customerId: b.session.customerId, topics: [], createdAt: c.now(), ratings: { create: [...items].map(([menuItemId, name]) => ({ outletId: c.outletId, menuItemId, name })) } },
  });
  const cu = b.session.customer;
  const link = `${baseUrl()}/f/${f.token}`;
  if (cu?.consentTransactional) await sendMessage(c, { channel: 'whatsapp', type: 'feedback_request', to: cu.phone, toName: cu.name, link, vars: { restaurant: c.outlet.name, link }, payload: { dishes: [...items.values()] } });
});

const byToken = async (token: string) => {
  const f = must(await prisma.feedback.findUnique({ where: { token }, include: { ratings: true } }), 'This feedback link is not valid');
  return { f, c: await ctxFor(f.outletId) };
};
open('GET /public/feedback/:token', 'public', { rate: { max: 120, windowSec: 60 } }, async ({ params }) => {
  const { f, c } = await byToken(params.token);
  return { outlet: { name: c.outlet.name }, submitted: !!f.submittedAt, items: f.ratings.map((r) => ({ id: r.id, name: r.name })), reviewUrl: f.submittedAt ? c.outlet.googleReviewUrl || null : null };
});
const star = z.number().int().min(1).max(5);
open('POST /public/feedback/:token', 'public', {
  body: z.object({ overall: star, staff: star.optional(), cleanliness: star.optional(), comment: zText(1000).default(''), items: z.array(z.object({ id: z.string(), rating: star })).max(60) }), rate: { max: 30, windowSec: 60 },
}, async ({ params, body }) => {
  const { f, c } = await byToken(params.token);
  const quick = await new FallbackAIProvider().run(sentimentTask, body);
  await c.tx(async (x) => {
    const r = await x.db.feedback.updateMany({ where: { id: f.id, submittedAt: null }, data: { overall: body.overall, staffRating: body.staff, cleanliness: body.cleanliness, comment: body.comment, ...quick, submittedAt: x.now() } });
    if (!r.count) throw conflict('You already sent feedback for this visit. Thank you!');
    for (const i of body.items) await x.db.itemRating.updateMany({ where: { id: i.id, feedbackId: f.id }, data: { rating: i.rating } });
    const low = [body.overall, body.staff, body.cleanliness, ...body.items.map((i) => i.rating)].some((n) => n !== undefined && n <= 2);
    if (low) await alertLow(x, f.id, body);
    if ((body.cleanliness ?? 5) <= 2 || (quick.topics.includes('hygiene') && quick.sentiment === 'negative')) await hygieneTask(x, f.id, body.comment, body.cleanliness);
    x.emit({ type: 'feedback' });
  });
  // The word list above already raised anything urgent; a local model then refines the labels in the background.
  if (body.comment && env.aiProvider !== 'fallback') void refine(c, f.id, body).catch((e) => log.error('review labelling failed', { outletId: c.outletId, err: e }));
  // The same answer for every rating: no review gating (ADR-006).
  return { ok: true, reviewUrl: c.outlet.googleReviewUrl || null };
});
async function alertLow(c: Ctx, id: string, b: { overall: number; comment: string }) {
  const title = `Low rating: ${b.overall} of 5${b.comment ? `. "${b.comment.slice(0, 80)}"` : ''}`;
  await raiseAlert(c, { kind: 'low_rating', title, body: b.comment, targetRole: 'manager', priority: 'high' });
  for (const m of await c.db.staff.findMany({ where: { role: 'manager', active: true } })) await sendMessage(c, { channel: 'whatsapp', type: 'manager_alert', to: m.phone, toName: m.name, vars: { text: title }, payload: { feedbackId: id } });
}
async function hygieneTask(c: Ctx, id: string, comment: string, cleanliness?: number) {
  if (await c.db.task.findFirst({ where: { source: 'feedback', sourceId: id } })) return;
  await createTask(c, { title: 'Check a customer’s hygiene complaint', detail: `${cleanliness ? `Cleanliness rated ${cleanliness} of 5. ` : ''}${comment}`, source: 'feedback', sourceId: id, severity: 'high' });
}
async function refine(c: Ctx, id: string, b: { comment: string; overall: number }) {
  const r = await runAi(c, sentimentTask, b);
  if (r.fallbackUsed) return;
  await c.tx(async (x) => {
    await x.db.feedback.update({ where: { id }, data: r.data });
    if (r.data.topics.includes('hygiene') && r.data.sentiment === 'negative') await hygieneTask(x, id, b.comment);
    x.emit({ type: 'feedback' });
  });
}
staff('GET /feedback', MANAGE, {}, async ({ ctx }) => {
  const [list, sent, items] = await Promise.all([
    ctx.db.feedback.findMany({ where: { submittedAt: { not: null } }, orderBy: { submittedAt: 'desc' }, take: 100, include: { ratings: true } }),
    ctx.db.feedback.count(),
    ctx.db.itemRating.groupBy({ by: ['menuItemId', 'name'], where: { rating: { not: null } }, _avg: { rating: true }, _count: { rating: true } }),
  ]);
  const avg = (k: 'overall' | 'staffRating' | 'cleanliness') => { const v = list.map((f) => f[k]).filter((x): x is number => x !== null); return v.length ? { avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null; };
  return { list, requested: sent, received: await ctx.db.feedback.count({ where: { submittedAt: { not: null } } }), overall: avg('overall'), staff: avg('staffRating'), cleanliness: avg('cleanliness'), items: items.map((i) => ({ menuItemId: i.menuItemId, name: i.name, avg: i._avg.rating!, n: i._count.rating })).sort((a, b) => b.avg - a.avg) };
});
