import { createHmac } from 'node:crypto';
import type { Outlet, Payment } from '@prisma/client';
import { fixed2 } from '@/lib/money';
import { safeEqual } from './crypto';

export interface PaymentGateway { name: string; createLink(p: Payment, o: Outlet, returnUrl: string): Promise<{ payUrl: string; ref: string }>; }

/** Opens the in-app mock UPI screen with success and failure buttons. */
class MockGateway implements PaymentGateway {
  name = 'mock';
  async createLink(p: Payment, _o: Outlet, base: string) { return { payUrl: `${base}/pay/${p.token}`, ref: `mock-${p.id}` }; }
}
/** Razorpay payment links. A bill is only marked paid by the signed webhook, never by the browser. */
class RazorpayGateway implements PaymentGateway {
  name = 'razorpay';
  constructor(private id: string, private secret: string) {}
  async createLink(p: Payment, o: Outlet, base: string) {
    const res = await fetch(`${process.env.RAZORPAY_API_BASE ?? 'https://api.razorpay.com'}/v1/payment_links`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Basic ${Buffer.from(`${this.id}:${this.secret}`).toString('base64')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: p.amountPaise, currency: 'INR', reference_id: p.token, description: `Bill at ${o.name}`, callback_url: `${base}/pay/${p.token}`, callback_method: 'get' }),
    });
    const b = (await res.json()) as { id?: string; short_url?: string; error?: { description?: string } };
    if (!res.ok || !b.short_url) throw new Error(b.error?.description ?? `Payment gateway answered ${res.status}`);
    return { payUrl: b.short_url, ref: b.id ?? '' };
  }
}
export function gateway(): PaymentGateway {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
  return id && secret ? new RazorpayGateway(id, secret) : new MockGateway();
}
export function verifyRazorpay(raw: string, signature: string): boolean {
  const s = process.env.RAZORPAY_WEBHOOK_SECRET;
  return !!s && safeEqual(signature, createHmac('sha256', s).update(raw).digest('hex'));
}
/** Standard UPI intent, opened by any UPI app on the phone. */
export function upiLink(o: Outlet, p: Payment, note: string): string {
  const q = new URLSearchParams({ pa: o.upiVpa || 'demo@upi', pn: o.name, am: fixed2(p.amountPaise), cu: 'INR', tn: note, tr: p.token.slice(0, 30) });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}
