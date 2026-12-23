import { randomInt } from 'node:crypto';
import { handleApi } from '@/server/api';
import { ctxFor, type Ctx, type Role } from '@/server/ctx';
import { prisma } from '@/server/db';
import { provisionOutlet } from '@/server/modules/provision';

export interface Reply<T = any> { status: number; body: T; res: Response; } // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Client {
  get(p: string): Promise<Reply>; post(p: string, b?: unknown): Promise<Reply>;
  patch(p: string, b?: unknown): Promise<Reply>; put(p: string, b?: unknown): Promise<Reply>; del(p: string): Promise<Reply>;
}
export function client(headers: Record<string, string> = {}): Client {
  let cookie = headers.cookie ?? '';
  const call = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const res = await handleApi(new Request(`http://localhost/api${path}`, {
      method, headers: { 'x-hiq': 'main', 'content-type': 'application/json', ...headers, cookie },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const isJson = res.headers.get('content-type')?.includes('json');
    return { status: res.status, body: isJson ? await res.json() : Buffer.from(await res.arrayBuffer()), res };
  };
  return {
    get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b),
    put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p),
  };
}
export const anon = client();
export const phone = () => `+9198${String(randomInt(1e8)).padStart(8, '0')}`;

/** Signs in through the real OTP endpoints. */
export async function login(ph: string): Promise<Client> {
  const c = client();
  await c.post('/auth/otp/request', { phone: ph });
  const r = await c.post('/auth/otp/verify', { phone: ph, code: '123456' });
  if (r.status !== 200) throw new Error(`login failed: ${JSON.stringify(r.body)}`);
  return c;
}

export interface Tenant {
  outletId: string; owner: Client; ownerPhone: string; ctx(): Promise<Ctx>;
  staff(role: Role, name?: string, extra?: object): Promise<{ id: string; phone: string; client: Client }>;
  tables: { id: string; number: number; qrToken: string }[];
}
export async function tenant(name = 'Test Kitchen', tables = 12): Promise<Tenant> {
  const ownerPhone = phone();
  const { outlet } = await provisionOutlet({ restaurantName: name, ownerName: 'Asha', ownerPhone });
  const owner = await login(ownerPhone);
  const setup = await owner.post('/outlet/setup', {
    name, address: '12 MG Road', city: 'Hyderabad', state: 'Telangana', stateCode: '36', gstin: '36ABCDE1234F1Z5', fssaiNo: '12345678901234',
    areas: [{ name: 'Main Hall', tables: Math.ceil(tables / 2), seats: 4 }, { name: 'Terrace', tables: Math.floor(tables / 2), seats: 2 }],
  });
  if (setup.status !== 200) throw new Error(JSON.stringify(setup.body));
  const t = await owner.get('/tables');
  return {
    outletId: outlet.id, owner, ownerPhone, ctx: () => ctxFor(outlet.id), tables: t.body.tables,
    async staff(role, n = role, extra = {}) {
      const ph = phone();
      const r = await owner.post('/staff', { name: n, role, phone: ph, ...extra });
      if (r.status !== 200) throw new Error(JSON.stringify(r.body));
      return { id: r.body.id, phone: ph, client: await login(ph) };
    },
  };
}
export async function addItem(t: Tenant, name: string, rupee: number, extra: object = {}) {
  const cats = await t.owner.get('/menu');
  const cat = cats.body.categories[0]?.id ?? (await t.owner.post('/menu/categories', { name: 'Mains' })).body.id;
  const r = await t.owner.post('/menu/items', { categoryId: cat, name, pricePaise: rupee * 100, ...extra });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  return r.body as { id: string; variants: { id: string; name: string }[]; addOns: { id: string }[] };
}
/** Moves one outlet's clock, the same mechanism as the demo panel's fast-forward. */
export async function advance(outletId: string, sec: number) {
  await prisma.outlet.update({ where: { id: outletId }, data: { clockOffsetMs: { increment: sec * 1000 } } });
}
/** Pins an outlet's clock to a restaurant-local time. */
export async function setClock(outletId: string, iso: string) {
  await prisma.outlet.update({ where: { id: outletId }, data: { clockOffsetMs: Date.parse(iso) - Date.now() } });
}
export { prisma };

// ---------- Dine-in helpers ----------
export interface Diner extends Client { token: string; sessionId: string }
/** Scans a table's QR code the way the customer page does. */
export async function scan(t: Tenant, tableNumber: number): Promise<Diner> {
  const table = t.tables.find((x) => x.number === tableNumber)!;
  const r = await anon.post(`/t/${table.qrToken}/session`);
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  return Object.assign(client({ 'x-table-session': r.body.token }), { token: r.body.token as string, sessionId: r.body.sessionId as string });
}
export interface Line { menuItemId: string; qty: number; variantId?: string; addOnIds?: string[]; notes?: string }
export async function order(d: Diner, lines: Line[]): Promise<string> {
  for (const l of lines) {
    const r = await d.post('/c/cart', l);
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  }
  const r = await d.post('/c/orders', { idempotencyKey: `k${Math.random()}` });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  return r.body.orderId;
}
/** Scan, order, confirm, cook and serve. Returns the diner. */
export async function dine(t: Tenant, w: Client, tableNumber: number, lines: Line[]): Promise<Diner> {
  const d = await scan(t, tableNumber);
  const id = await order(d, lines);
  const c = await w.post(`/orders/${id}/confirm`);
  if (c.status !== 200) throw new Error(JSON.stringify(c.body));
  await t.owner.post(`/tickets/${c.body.ticketId}/status`, { status: 'PREPARING' });
  await t.owner.post(`/tickets/${c.body.ticketId}/status`, { status: 'READY' });
  await w.post(`/tickets/${c.body.ticketId}/status`, { status: 'SERVED' });
  return d;
}
/** Dine, bill and pay in cash. */
export async function dineAndPay(t: Tenant, w: Client, n: number, lines: Line[], method: 'cash' | 'card' = 'cash') {
  const d = await dine(t, w, n, lines);
  const b = await w.post(`/sessions/${d.sessionId}/bill`);
  if (b.status !== 200) throw new Error(JSON.stringify(b.body));
  const p = await w.post(`/bills/${b.body.id}/pay`, { method });
  if (p.status !== 200) throw new Error(JSON.stringify(p.body));
  return { d, bill: b.body };
}
