import { beforeAll, describe, expect, it } from 'vitest';
import { dispatchDue, sendMessage } from '@/server/messaging';
import { addItem, anon, dineAndPay, prisma, tenant, type Client, type Tenant } from '../helpers';

let t: Tenant, w: Client, dosa: string, coffee: string, n = 0;
beforeAll(async () => {
  t = await tenant('Feedback House', 12);
  await t.owner.patch('/outlet/settings', { googleReviewUrl: 'https://g.page/r/feedback-house/review' });
  w = (await t.staff('waiter')).client;
  await w.post('/attendance/check-in');
  await t.staff('manager', 'Meera');
  dosa = (await addItem(t, 'Masala Dosa', 120)).id;
  coffee = (await addItem(t, 'Filter Coffee', 50)).id;
  await addItem(t, 'Vada', 60);
});
const visit = async () => {
  const { d } = await dineAndPay(t, w, ++n, [{ menuItemId: dosa, qty: 2 }, { menuItemId: coffee, qty: 1 }]);
  return ((await d.get('/c/bill')).body.feedbackUrl as string).split('/f/')[1];
};

describe('TC-FB-01 dish-specific form', () => {
  it('asks only about the dishes on the bill', async () => {
    const tok = await visit();
    const f = (await anon.get(`/public/feedback/${tok}`)).body;
    expect(f.items.map((i: { name: string }) => i.name).sort()).toEqual(['Filter Coffee', 'Masala Dosa']);
    const r = await anon.post(`/public/feedback/${tok}`, { overall: 5, staff: 4, cleanliness: 5, comment: '', items: f.items.map((i: { id: string }) => ({ id: i.id, rating: 5 })) });
    expect(r.status).toBe(200);
    expect(await prisma.itemRating.count({ where: { outletId: t.outletId, rating: 5 } })).toBe(2);
    expect((await anon.post(`/public/feedback/${tok}`, { overall: 1, items: [] })).status).toBe(409);
  });
});
describe('TC-FB-02 low rating', () => {
  it('alerts the manager and opens a hygiene task', async () => {
    const tok = await visit();
    await anon.post(`/public/feedback/${tok}`, { overall: 2, staff: 4, cleanliness: 1, comment: 'Found hair and sticky table', items: [] });
    const fb = await prisma.feedback.findFirstOrThrow({ where: { token: tok } });
    expect(fb.topics).toContain('hygiene');
    expect(fb.sentiment).toBe('negative');
    expect(await prisma.alert.findFirst({ where: { outletId: t.outletId, kind: 'low_rating', targetRole: 'manager' } })).toBeTruthy();
    expect(await prisma.message.findFirst({ where: { outletId: t.outletId, type: 'manager_alert' } })).toBeTruthy();
    expect(await prisma.task.findFirstOrThrow({ where: { outletId: t.outletId, source: 'feedback', sourceId: fb.id } })).toMatchObject({ severity: 'high', status: 'open' });
  });
});
describe('TC-FB-03 no review gating', () => {
  it('two stars and five stars get the identical answer', async () => {
    const send = async (overall: number) => { const tok = await visit(); return (await anon.post(`/public/feedback/${tok}`, { overall, items: [] })).body; };
    const [low, high] = [await send(2), await send(5)];
    expect(low).toEqual(high);
    expect(low.reviewUrl).toBe('https://g.page/r/feedback-house/review');
  });
});
describe('TC-MSG-01 outbox', () => {
  it('shows every channel with recipient, template, payload and time', async () => {
    const c = await t.ctx();
    await sendMessage(c, { channel: 'whatsapp', type: 'bill', to: '+919800000001', vars: { restaurant: 'F', invoice: '1', total: '₹1', link: 'x' } });
    await sendMessage(c, { channel: 'voice_call', type: 'waiter_new_order', to: '+919800000001', vars: { table: 3, items: 2 } });
    await sendMessage(c, { channel: 'sms', type: 'order_status', to: '+919800000001', vars: { restaurant: 'F', table: 3 } });
    await sendMessage(c, { channel: 'whatsapp', type: 'payslip', to: '+919800000001', vars: { name: 'R', month: 'Dec', net: '₹1', link: '' }, lang: 'hi' });
    await dispatchDue();
    const { messages } = (await t.owner.get('/messages')).body;
    for (const [channel, type] of [['whatsapp', 'bill'], ['voice_call', 'waiter_new_order'], ['sms', 'order_status'], ['whatsapp', 'payslip']])
      expect(messages.find((m: { channel: string; type: string }) => m.channel === channel && m.type === type)).toMatchObject({ status: 'sent', recipient: '+919800000001', template: expect.stringContaining(type), payload: expect.any(Object), createdAt: expect.any(String) });
  });
});
describe('TC-MSG-02 STOP', () => {
  it('ends marketing at once and later sends skip the number', async () => {
    const phone = '+919800000002';
    await prisma.customer.create({ data: { outletId: t.outletId, phone, consentTransactional: true, consentMarketing: true } });
    const c = await t.ctx();
    const queued = await sendMessage(c, { channel: 'whatsapp', type: 'marketing', to: phone, vars: { text: 'Offer' } });
    expect(queued).not.toBeNull();
    expect((await t.owner.post('/messages/simulate-inbound', { from: phone, text: 'STOP' })).body.optedOut).toBe(true);
    expect((await prisma.customer.findFirstOrThrow({ where: { phone } })).consentMarketing).toBe(false);
    await dispatchDue();
    expect((await prisma.message.findUniqueOrThrow({ where: { id: queued!.id } })).status).toBe('skipped');
    expect(await sendMessage(c, { channel: 'whatsapp', type: 'marketing', to: phone, vars: { text: 'Offer' } })).toBeNull();
  });
});
