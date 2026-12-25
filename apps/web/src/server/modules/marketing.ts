import { z } from 'zod';
import { bp, formatPaise } from '@/lib/money';
import { minutesToClock } from '@/lib/time';
import { runAi } from '../ai';
import { captionTask, cleanTags } from '../ai/tasks';
import { staff } from '../api/router';
import { guarded } from '../breaker';
import type { Ctx } from '../ctx';
import { env } from '../env';
import { bad, conflict, must } from '../errors';
import { sendMessage } from '../messaging';
import { MANAGE } from '../roles';
import { onMinute } from '../schedule';
import { zDay, zName, zPaise, zPhone, zText } from '../validate';
import { couponHooks } from './billing';
import { runForecast } from './forecast';
import { baseUrl } from './outlet';

const F = { feature: 'marketing' as const };

// ---------- Coupons (MKT-05) ----------
const zCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Use 3 to 20 letters and digits');
const worth = (cp: { kind: string; value: number }, subtotal: number) => (cp.kind === 'percent' ? bp(subtotal, cp.value) : cp.value);
couponHooks.resolve = async (c, code, subtotal) => {
  const cp = await c.db.coupon.findFirst({ where: { code } }), today = c.today();
  if (!cp?.active) throw bad('That coupon code is not valid');
  if ((cp.validFrom && today < cp.validFrom) || (cp.validTo && today > cp.validTo)) throw bad('That coupon is not valid today');
  if (subtotal < cp.minBillPaise) throw bad(`This coupon needs a bill of at least ${formatPaise(cp.minBillPaise)}`);
  // Bills that are open with this coupon hold a use, so two tables cannot both take the last one.
  if (cp.maxRedemptions && (await c.db.couponRedemption.count({ where: { couponId: cp.id } })) + (await c.db.bill.count({ where: { couponId: cp.id, status: 'ISSUED' } })) >= cp.maxRedemptions) throw bad('This coupon has been used up');
  return { couponId: cp.id, discountPaise: worth(cp, subtotal), reason: `Coupon ${cp.code}` };
};
/** Counted when the bill is paid, so tried and abandoned codes do not inflate results. */
couponHooks.redeemed = async (c, b) => {
  const cp = await c.db.coupon.findUniqueOrThrow({ where: { id: b.couponId! } });
  // Only the coupon's own share: the same bill can also carry a manager's discount.
  await c.db.couponRedemption.create({ data: { outletId: c.outletId, couponId: cp.id, billId: b.id, discountPaise: Math.min(b.discountPaise, worth(cp, b.subtotalPaise)), revenuePaise: b.totalPaise, createdAt: c.now() } });
  c.emit({ type: 'marketing' });
};
const results = (r: { revenuePaise: number }[]) => ({ redeemed: r.length, revenuePaise: r.reduce((s, x) => s + x.revenuePaise, 0) });
staff('GET /coupons', MANAGE, F, async ({ ctx }) => ({ coupons: (await ctx.db.coupon.findMany({ include: { redemptions: true }, orderBy: { code: 'asc' } })).map(({ redemptions, ...c }) => ({ ...c, ...results(redemptions) })) }));
staff('POST /coupons', MANAGE, { ...F, body: z.object({ code: zCode, kind: z.enum(['percent', 'flat']), value: z.number().int().min(1), minBillPaise: zPaise.default(0), maxRedemptions: z.number().int().min(1).nullish(), validFrom: zDay.nullish(), validTo: zDay.nullish() }) }, async ({ ctx, body }) => {
  if (body.kind === 'percent' && body.value > 10_000) throw bad('A discount cannot be more than 100%');
  const r = await ctx.db.coupon.create({ data: { ...body, outletId: ctx.outletId } });
  await ctx.audit('coupon.create', 'Coupon', r.id, undefined, body);
  ctx.emit({ type: 'marketing' });
  return r;
});
staff('PATCH /coupons/:id', MANAGE, { ...F, body: z.object({ active: z.boolean() }) }, async ({ ctx, params, body }) => { await ctx.db.coupon.update({ where: { id: params.id }, data: body }); ctx.emit({ type: 'marketing' }); });

// ---------- Instagram (MKT-01, MKT-02) ----------
interface Publisher { name: string; publish(p: { caption: string; imageUrl: string }): Promise<string> }
const mock: Publisher = { name: 'mock', async publish() { return `mock-ig-${Date.now()}`; } };
/** Meta Graph API: create a media container, then publish it. Instagram fetches the photo itself, so it needs a public URL. */
const graph = (token: string, user: string): Publisher => ({
  name: 'instagram',
  async publish({ caption, imageUrl }) {
    if (!imageUrl.startsWith('https://')) throw new Error('Instagram needs a dish photo on a public https address');
    const call = async (path: string, body: object) => {
      const r = await guarded('Instagram', () => fetch(`${process.env.INSTAGRAM_API_BASE ?? 'https://graph.facebook.com/v21.0'}/${user}/${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }));
      const j = (await r.json()) as { id?: string; error?: { message: string } };
      if (!r.ok || !j.id) throw new Error(j.error?.message ?? `Instagram answered ${r.status}`);
      return j.id;
    };
    return call('media_publish', { creation_id: await call('media', { image_url: imageUrl, caption }) });
  },
});
const publisher = () => { const { INSTAGRAM_TOKEN: t, INSTAGRAM_USER_ID: u } = process.env; return t && u ? graph(t, u) : mock; };

staff('POST /marketing/caption', MANAGE, { ...F, body: z.object({ menuItemId: z.string().optional(), offer: zText(200).default(''), couponCode: zText(20).default(''), lang: z.enum(['en', 'hi', 'te']).default('en') }) }, async ({ ctx, body }) => {
  const m = body.menuItemId ? must(await ctx.db.menuItem.findUnique({ where: { id: body.menuItemId } }), 'Dish not found') : null;
  if (!m && !body.offer) throw bad('Choose a dish or describe the offer');
  const dish = m ? (body.lang === 'hi' && m.nameHi) || (body.lang === 'te' && m.nameTe) || m.name : '';
  const r = await runAi(ctx, captionTask, { dish, offer: body.offer, couponCode: body.couponCode.toUpperCase(), lang: body.lang, restaurant: ctx.outlet.name, city: ctx.outlet.city }, env.writingLangs.includes(body.lang) ? {} : { provider: 'fallback' });
  const code = body.couponCode.toUpperCase();
  // The code must be right whatever the model wrote.
  const caption = code && !r.data.caption.includes(code) ? `${r.data.caption} ${code}` : r.data.caption;
  return { ...r, data: { caption, hashtags: cleanTags(r.data.hashtags) } };
});
staff('GET /marketing/posts', MANAGE, F, async ({ ctx }) => {
  const [posts, red] = await Promise.all([ctx.db.instagramPost.findMany({ orderBy: { createdAt: 'desc' }, take: 60 }), ctx.db.couponRedemption.findMany()]);
  const items = await ctx.db.menuItem.findMany({ where: { id: { in: posts.flatMap((p) => p.menuItemId ?? []) } }, select: { id: true, name: true, art: true, photoFileId: true } });
  return { provider: publisher().name, posts: posts.map((p) => ({ ...p, item: items.find((i) => i.id === p.menuItemId) ?? null, ...results(red.filter((r) => p.couponId && r.couponId === p.couponId && (!p.publishedAt || r.createdAt >= p.publishedAt))) })) };
});
staff('POST /marketing/posts', MANAGE, { ...F, body: z.object({ title: zName(120), menuItemId: z.string().nullish(), lang: z.enum(['en', 'hi', 'te']), caption: zName(2000), hashtags: z.array(zText(60)).max(30), couponId: z.string().nullish(), scheduledAt: z.iso.datetime().nullish() }) }, async ({ ctx, body }) => {
  if (body.menuItemId) must(await ctx.db.menuItem.findUnique({ where: { id: body.menuItemId } }), 'Dish not found');
  if (body.couponId) must(await ctx.db.coupon.findUnique({ where: { id: body.couponId } }), 'Coupon not found');
  const r = await ctx.db.instagramPost.create({ data: { ...body, scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null, status: body.scheduledAt ? 'scheduled' : 'draft', outletId: ctx.outletId, createdAt: ctx.now() } });
  ctx.emit({ type: 'marketing' });
  return r;
});
async function publishPost(c: Ctx, id: string) {
  // Claim it first: a double click or two worker ticks must not post twice.
  const got = await c.db.instagramPost.updateMany({ where: { id, status: { in: ['draft', 'scheduled', 'failed'] } }, data: { status: 'publishing' } });
  if (!got.count) throw conflict('This post is already published');
  const p = await c.db.instagramPost.findUniqueOrThrow({ where: { id } }), pub = publisher();
  const item = p.menuItemId ? await c.db.menuItem.findUnique({ where: { id: p.menuItemId } }) : null;
  try {
    const externalId = await pub.publish({ caption: [p.caption, (p.hashtags as string[]).join(' ')].filter(Boolean).join('\n\n'), imageUrl: item?.photoFileId ? `${baseUrl()}/api/public/photo/${item.photoFileId}?as=jpg` : '' });
    await c.db.instagramPost.update({ where: { id }, data: { status: 'published', publishedAt: c.now(), provider: pub.name, externalId, error: '' } });
  } catch (e) { await c.db.instagramPost.update({ where: { id }, data: { status: 'failed', provider: pub.name, error: String(e instanceof Error ? e.message : e).slice(0, 300) } }); }
  c.emit({ type: 'marketing' });
  return c.db.instagramPost.findUniqueOrThrow({ where: { id } });
}
staff('POST /marketing/posts/:id/publish', MANAGE, F, async ({ ctx, params }) => { must(await ctx.db.instagramPost.findUnique({ where: { id: params.id } }), 'Post not found'); return publishPost(ctx, params.id); });
staff('DELETE /marketing/posts/:id', MANAGE, F, async ({ ctx, params }) => { const r = await ctx.db.instagramPost.deleteMany({ where: { id: params.id, status: { in: ['draft', 'scheduled', 'failed'] } } }); if (!r.count) throw conflict('Published posts stay in the feed'); ctx.emit({ type: 'marketing' }); });
export async function publishDue(c: Ctx) { for (const p of await c.db.instagramPost.findMany({ where: { status: 'scheduled', scheduledAt: { lte: c.now() } } })) await publishPost(c, p.id); }
onMinute(publishDue);

// ---------- Re-engagement (MKT-04): opted-in customers only ----------
const zCampaign = z.object({ kind: z.enum(['miss_you', 'birthday', 'launch', 'slow_day']), name: zName(80), message: zName(600), awayDays: z.number().int().min(1).max(365).default(30) });
type Target = Pick<z.infer<typeof zCampaign>, 'kind' | 'awayDays'>;
async function audience(c: Ctx, p: Target) {
  const all = (await c.db.customer.findMany({ where: p.kind === 'miss_you' ? { lastVisitAt: { lt: c.inSec(-p.awayDays * 86_400) } } : p.kind === 'birthday' ? { birthday: c.today().slice(5) } : {} }));
  const yes = all.filter((x) => x.consentMarketing);
  return { yes, withoutConsent: all.length - yes.length };
}
staff('POST /campaigns/preview', MANAGE, { ...F, body: zCampaign }, async ({ ctx, body }) => { const a = await audience(ctx, body); return { audience: a.yes.length, withoutConsent: a.withoutConsent }; });
staff('GET /campaigns', MANAGE, F, async ({ ctx }) => ({ campaigns: await ctx.db.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }), optedIn: await ctx.db.customer.count({ where: { consentMarketing: true } }), customers: await ctx.db.customer.count() }));
staff('POST /campaigns', MANAGE, { ...F, body: zCampaign }, ({ ctx, body: { awayDays, ...b } }) => ctx.db.campaign.create({ data: { ...b, params: { awayDays }, outletId: ctx.outletId, createdAt: ctx.now() } }));
staff('POST /campaigns/:id/send', MANAGE, F, ({ ctx, params }) => ctx.tx(async (c) => {
  const got = await c.db.campaign.updateMany({ where: { id: params.id, status: 'draft' }, data: { status: 'sent', sentAt: c.now() } });
  const p = must(await c.db.campaign.findUnique({ where: { id: params.id } }), 'Campaign not found');
  if (!got.count) throw conflict('This campaign was already sent');
  const a = await audience(c, { kind: p.kind as Target['kind'], awayDays: (p.params as { awayDays?: number }).awayDays ?? 30 });
  let sent = 0;
  for (const cu of a.yes) if (await sendMessage(c, { channel: 'whatsapp', type: 'marketing', to: cu.phone, toName: cu.name, vars: { text: p.message.replaceAll('{name}', cu.name || 'there') }, payload: { campaignId: p.id } })) sent++;
  const r = await c.db.campaign.update({ where: { id: p.id }, data: { audience: a.yes.length + a.withoutConsent, sent, skipped: a.withoutConsent } });
  await c.audit('campaign.send', 'Campaign', p.id, undefined, { name: p.name, sent, skipped: a.withoutConsent });
  c.emit({ type: 'marketing' });
  return r;
}));
/** DPDP: erase a guest on request. Bills stay (tax records) but no longer lead to a person. */
staff('POST /customers/forget', MANAGE, { body: z.object({ phone: zPhone }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const cu = must(await c.db.customer.findFirst({ where: { phone: body.phone } }), 'No guest with this number');
  await c.db.customer.update({ where: { id: cu.id }, data: { phone: `deleted-${cu.id}`, name: '', birthday: '', consentMarketing: false, consentTransactional: false } });
  await c.db.message.updateMany({ where: { recipient: body.phone }, data: { recipient: 'deleted', recipientName: '', body: '(deleted on request)', link: '', payload: {} } });
  await c.audit('customer.forget', 'Customer', cu.id);
  c.emit({ type: 'marketing' });
}));
/** Rush-hour-avoidance: name the quietest dinner this week and a quiet afternoon slot to offer. */
staff('GET /campaigns/quiet-times', MANAGE, F, async ({ ctx }) => {
  const f = await runForecast(ctx);
  if (f.historyDays < 7) return { suggestion: null };
  const open = f.days.slice(1).filter((d) => d.orders > 0), quiet = [...open].sort((a, b) => a.orders - b.orders)[0];
  if (!quiet) return { suggestion: null };
  const slot = quiet.hours.filter((h) => h.hour >= 14 && h.hour < 19).sort((a, b) => a.orders - b.orders)[0];
  return { suggestion: { dayKey: quiet.dayKey, day: quiet.day, orders: Math.round(quiet.orders), slot: slot ? `${minutesToClock(slot.hour * 60)} to ${minutesToClock((slot.hour + 1) * 60)}` : null } };
});
