import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

test('PLT-02: changing the forwarded-address headers does not reset the sign-in limit', async ({ request }) => {
  const codes: number[] = [];
  for (let i = 0; i < 40; i++) codes.push((await request.post('/api/auth/login', { headers: { 'x-hiq': 'main', 'x-forwarded-for': `10.9.8.${i}`, 'x-hiq-peer': `10.9.7.${i}` }, data: { email: `nobody${i}@example.in`, password: 'x' } })).status());
  expect(codes.slice(0, 30)).not.toContain(429);
  expect(codes.slice(30).every((c) => c === 429)).toBe(true);
});
test('STF-03: Wi-Fi-only check-in goes by the real connection, not by a header', async ({ browser }) => {
  const [owner, waiter] = [await signIn(browser, 'owner'), await signIn(browser, 'waiter')];
  await api(owner, '/outlet/settings', 'PATCH', { settings: { attendanceLanOnly: true } });
  // This machine is on the network, so a header claiming otherwise changes nothing.
  const r = await waiter.request.post('/api/attendance/check-in', { headers: { 'x-hiq': 'main', 'x-forwarded-for': '49.37.1.2', 'x-hiq-peer': '49.37.1.2' } });
  expect(r.status()).toBe(200);
});
test('pages cannot be framed by other sites or load plug-ins', async ({ request }) => {
  const h = (await request.get('/login')).headers();
  expect(h['content-security-policy']).toContain("frame-ancestors 'self'"); expect(h['content-security-policy']).toContain("object-src 'none'"); expect(h['x-content-type-options']).toBe('nosniff');
});
