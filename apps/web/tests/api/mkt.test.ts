import { beforeAll, describe, expect, it } from 'vitest';
import { dispatchDue } from '@/server/messaging';
import { publishDue } from '@/server/modules/marketing';
import { addItem, advance, dine, prisma, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, biryani: string;
beforeAll(async () => {
  t = await tenant('Promo House', 8);
  w = (await t.staff('waiter')).client;
  await w.post('/attendance/check-in');
  biryani = (await addItem(t, 'Chicken Dum Biryani', 1000, { nameHi: 'चिकन दम बिरयानी', nameTe: 'చికెన్ దమ్ బిర్యానీ' })).id;
});

describe('TC-MKT-01 Instagram post and coupon', () => {
  it.each([['en', /Biryani/], ['hi', /[\u0900-\u097F]/], ['te', /[\u0C00-\u0C7F]/]])('writes a caption and hashtags in %s', async (lang, re) => {
    const r = (await t.owner.post('/marketing/caption', { menuItemId: biryani, offer: 'Weekend Biryani Offer', couponCode: 'BIRYANI15', lang })).body;
    expect(r.data.caption).toMatch(re);
    expect(r.data.caption).toContain('BIRYANI15');
    expect(r.data.hashtags.length).toBeGreaterThanOrEqual(3);
    expect(r.data.hashtags.every((h: string) => /^#[\p{L}\p{M}\p{N}_]+$/u.test(h))).toBe(true);
  });
  it('publishes to the mock feed, applies the coupon at billing and counts the sale', async () => {
    const cp = (await t.owner.post('/coupons', { code: 'biryani15', kind: 'percent', value: 1500, minBillPaise: 50_000, maxRedemptions: 2 })).body;
    expect(cp.code).toBe('BIRYANI15');
    const post = (await t.owner.post('/marketing/posts', { title: 'Weekend Biryani Offer', menuItemId: biryani, lang: 'en', caption: 'Biryani weekend. Use BIRYANI15', hashtags: ['#biryani'], couponId: cp.id })).body;
    expect((await t.owner.post(`/marketing/posts/${post.id}/publish`)).status).toBe(200);
    const feed = (await t.owner.get('/marketing/posts')).body.posts;
    expect(feed[0]).toMatchObject({ status: 'published', provider: 'mock', title: 'Weekend Biryani Offer' });
    const d = await dine(t, w, 1, [{ menuItemId: biryani, qty: 1 }]);
    const b = (await w.post(`/sessions/${d.sessionId}/bill`, { couponCode: 'biryani15' })).body;
    expect(b).toMatchObject({ discountPaise: 15_000, taxablePaise: 85_000 });
    let r = (await t.owner.get('/marketing/posts')).body.posts[0];
    expect(r.redeemed).toBe(0); // counted when paid, not when tried
    await w.post(`/bills/${b.id}/pay`, { method: 'cash' });
    r = (await t.owner.get('/marketing/posts')).body.posts[0];
    expect(r).toMatchObject({ redeemed: 1, revenuePaise: b.totalPaise });
  });
  it('refuses coupons that are unknown, below the minimum or used up', async () => {
    const small = await addItem(t, 'Papad', 50);
    const d = await dine(t, w, 2, [{ menuItemId: small.id, qty: 1 }]);
    expect((await w.post(`/sessions/${d.sessionId}/bill`, { couponCode: 'NOPE' })).status).toBe(400);
    expect((await w.post(`/sessions/${d.sessionId}/bill`, { couponCode: 'BIRYANI15' })).body.error).toMatch(/₹500/);
    const d2 = await dine(t, w, 3, [{ menuItemId: biryani, qty: 1 }]);
    const b = (await w.post(`/sessions/${d2.sessionId}/bill`, { couponCode: 'BIRYANI15' })).body;
    await w.post(`/bills/${b.id}/pay`, { method: 'cash' });
    const d3 = await dine(t, w, 4, [{ menuItemId: biryani, qty: 1 }]);
    expect((await w.post(`/sessions/${d3.sessionId}/bill`, { couponCode: 'BIRYANI15' })).body.error).toMatch(/used up/);
  });
  it('MKT-02: a scheduled post goes out at its time, once', async () => {
    const p = (await t.owner.post('/marketing/posts', { title: 'Later', lang: 'en', caption: 'Hi', hashtags: [], scheduledAt: new Date(Date.now() + 3_600_000).toISOString() })).body;
    expect(p.status).toBe('scheduled');
    await publishDue(await t.ctx());
    expect((await prisma.instagramPost.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('scheduled');
    await advance(t.outletId, 3601);
    await publishDue(await t.ctx());
    expect((await prisma.instagramPost.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('published');
  });
});

describe('MKT-04 re-engagement', () => {
  it('reaches only opted-in customers who have been away', async () => {
    const old = new Date(Date.now() - 40 * 86_400_000);
    await prisma.customer.createMany({ data: [
      { outletId: t.outletId, phone: '+919800000011', name: 'Yes', consentMarketing: true, consentTransactional: true, lastVisitAt: old },
      { outletId: t.outletId, phone: '+919800000012', name: 'No consent', consentTransactional: true, lastVisitAt: old },
      { outletId: t.outletId, phone: '+919800000013', name: 'Recent', consentMarketing: true, lastVisitAt: new Date() },
      { outletId: t.outletId, phone: '+919800000014', name: 'Stopped', consentMarketing: false, optedOutAt: old, lastVisitAt: old },
    ] });
    const body = { kind: 'miss_you', name: 'We miss you', message: 'Hi {name}, come back for 10% off', awayDays: 30 };
    expect((await t.owner.post('/campaigns/preview', body)).body).toEqual({ audience: 1, withoutConsent: 2 });
    const c = (await t.owner.post('/campaigns', body)).body;
    const sent = (await t.owner.post(`/campaigns/${c.id}/send`)).body;
    expect(sent).toMatchObject({ sent: 1 });
    await dispatchDue();
    const m = await prisma.message.findMany({ where: { outletId: t.outletId, category: 'marketing' } });
    expect(m.map((x) => x.recipient)).toEqual(['+919800000011']);
    expect(m[0].body).toContain('Hi Yes');
    expect(m[0].body).toContain('STOP');
    expect((await t.owner.post(`/campaigns/${c.id}/send`)).status).toBe(409);
  });
});
