import type { Browser, Page } from '@playwright/test';

export const PHONES = { owner: '9000000001', manager: '9000000002', cashier: '9000000003', waiter: '9000000004', waiter2: '9000000005', kitchen: '9000000007' };
/** Each person gets their own browser context, like separate devices. */
export async function signIn(browser: Browser, who: keyof typeof PHONES, viewport = { width: 1280, height: 800 }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto('/login');
  await page.getByLabel('Mobile number').fill(PHONES[who]);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
}
export async function api<T = Record<string, never>>(page: Page, path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await page.request.fetch(`/api${path}`, { method, headers: { 'x-hiq': 'main', 'content-type': 'application/json' }, data: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
  return r.json();
}
export async function tableLink(manager: Page, n: number): Promise<string> {
  const { tables } = await api<{ tables: { number: number; qrUrl: string }[] }>(manager, '/tables');
  return new URL(tables.find((t) => t.number === n)!.qrUrl).pathname;
}
export const phoneSize = { width: 390, height: 844 };
