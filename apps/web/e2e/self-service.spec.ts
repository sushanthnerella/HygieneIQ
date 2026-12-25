import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { phoneSize } from './helpers';

/** TC-PORT-03 and TC-CAM-07 on a server without the demo. One owner, alone, from sign-up to a working camera. */
test.describe.configure({ mode: 'serial' });
let page: Page, code = '';
test.beforeAll(async ({ browser }) => { page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); });
const PASSWORD = 'idli vada sambar';

test('an owner signs up with email, keeps the recovery code and finishes setup', async () => {
  await page.goto('/'); await page.getByRole('link', { name: 'Add your restaurant' }).click();
  await page.getByLabel('Restaurant name').fill('Annapurna Tiffins'); await page.getByLabel('Your name').fill('Lata'); await page.getByLabel('Mobile number').fill('98765 01234');
  await page.getByLabel('Email').fill('lata@example.in'); await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create restaurant' }).click();
  code = (await page.getByTestId('recovery-code').textContent())!; const go = page.getByRole('button', { name: 'Open my restaurant' });
  await expect(go).toBeDisabled(); await page.getByLabel('I have saved my recovery code').check(); await go.click();
  await page.getByLabel('Address').fill('4 Temple Street'); await expect(page.getByLabel('Phone', { exact: true })).toHaveValue('+919876501234'); await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('UPI ID for payments').fill('annapurna@okicici'); await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Tables').fill('4'); await page.getByRole('button', { name: 'Create tables and QR codes' }).click();
  await expect(page.getByRole('button', { name: /^Table 4/ })).toBeVisible();
});
test('the checklist shows what is left, and a dish appears on a guest’s phone', async ({ browser }) => {
  await page.goto('/app'); const list = page.getByRole('region', { name: 'Getting started' });
  await expect(list.getByText('3 steps left')).toBeVisible();
  page.once('dialog', (d) => d.accept('Tiffins')); await page.goto('/app/menu'); await page.getByRole('button', { name: 'Add category' }).first().click();
  await expect(page.getByRole('heading', { name: 'Tiffins' })).toBeVisible(); await page.getByRole('button', { name: 'Add dish' }).click();
  await page.getByLabel('Dish name').fill('Ghee Idli'); await page.getByLabel('Price (₹)').first().fill('60'); await page.getByRole('button', { name: 'Save dish' }).click();
  await expect(page.getByText('Ghee Idli')).toBeVisible();
  await page.goto('/app/setup'); await page.getByRole('button', { name: /^Table 1/ }).click(); const url = (await page.getByRole('link', { name: 'Open the customer menu' }).getAttribute('href'))!;
  const guest = await (await browser.newContext({ viewport: phoneSize })).newPage();
  // Google counts a page as steady below 0.1.
  await guest.addInitScript(() => { const w = window as unknown as { cls: number }; w.cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
  await guest.goto(new URL(url).pathname); await expect(guest.getByText('Ghee Idli')).toBeVisible(); await guest.waitForTimeout(500);
  expect(await guest.evaluate(() => (window as unknown as { cls: number }).cls)).toBeLessThan(0.1);
  // The number follows the finger, and ends where the last tap left it.
  await guest.getByRole('button', { name: 'Add Ghee Idli' }).click(); await guest.getByRole('dialog').getByRole('button', { name: /^Add ₹/ }).click(); await guest.getByRole('button', { name: /View cart/ }).click();
  await guest.route('**/api/c/cart/**', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); });
  const more = guest.getByRole('button', { name: 'One more' }); await more.click(); await more.click(); await more.click();
  await expect(guest.getByRole('button', { name: /Place order/ })).toContainText('₹240', { timeout: 250 });
  await guest.waitForTimeout(2200); await expect(guest.getByRole('button', { name: /Place order/ })).toContainText('₹240'); await guest.context().close();
});
test('the guide opens without signing in, and every link in it goes somewhere', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: phoneSize })).newPage(); await p.goto('/guide#cctv'); await expect(p.getByRole('heading', { name: 'Connect your CCTV cameras' })).toBeInViewport();
  const broken = await p.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(a.getAttribute('href')!.slice(1))).length + [...document.images].filter((i) => i.width < 200 || i.height < 100).length); expect(broken, 'links that go nowhere, or pictures with no space kept for them').toBe(0);
  for (const src of await p.evaluate(() => [...document.images].map((i) => i.src))) expect((await p.request.get(src)).status(), src).toBe(200);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await p.context().close();
});
test('the downloaded camera link connects a camera on the restaurant’s network', async () => {
  test.skip(!process.env.VISION_PYTHON || !fs.existsSync(process.env.VISION_PYTHON), 'needs the camera libraries');
  test.setTimeout(120_000);
  // A camera only this machine can reach, showing the sample dining room.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hiq-link-')), vision = path.resolve('../../services/vision'), jpg = path.join(dir, 'room.jpg');
  execFileSync(process.env.VISION_PYTHON!, ['-c', `import cv2,sys; c=cv2.VideoCapture(sys.argv[1]); cv2.imwrite(sys.argv[2], c.read()[1])`, path.join(vision, 'samples/dining-640x360.mp4'), jpg]);
  const cam = http.createServer((_q, s) => { s.setHeader('content-type', 'image/jpeg'); s.end(fs.readFileSync(jpg)); }).listen(0, '127.0.0.1'); let pc: ChildProcess | undefined;
  try {
    await page.goto('/app/cameras'); await expect(page.getByRole('button', { name: 'Add camera' })).toBeDisabled();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the camera link' }).click()]); const zip = path.join(dir, 'link.zip'); await dl.saveAs(zip);
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir]); await expect(page.getByText('Waiting for the PC to connect…')).toBeVisible();
    pc = spawn(process.env.VISION_PYTHON!, ['-m', 'app.link'], { cwd: path.join(dir, 'hygieneiq-camera-link'), env: { PATH: process.env.PATH, HOME: dir, NODE_ENV: 'production' }, stdio: 'ignore' });
    await expect(page.getByText('Camera link: working')).toBeVisible({ timeout: 40_000 });
    await page.getByRole('button', { name: 'Add camera' }).first().click(); await page.getByLabel('Name', { exact: true }).fill('Main hall'); await page.getByLabel('Make of the camera or recorder').selectOption('http');
    await page.getByLabel('Link', { exact: true }).fill('http://127.0.0.1:1/x.jpg'); await page.getByRole('button', { name: 'Connect and check' }).click(); await expect(page.getByText(/No picture from this camera/)).toBeVisible({ timeout: 35_000 });
    await page.getByLabel('Link', { exact: true }).fill(`http://127.0.0.1:${(cam.address() as AddressInfo).port}/room.jpg`); await page.getByRole('button', { name: 'Connect and check' }).click();
    await expect(page.getByRole('heading', { name: 'Main hall' })).toBeVisible({ timeout: 35_000 }); await expect(page.getByText('Working', { exact: true })).toBeVisible({ timeout: 30_000 });
    // A live picture, sent by the PC because this page is open.
    const live = page.getByAltText('Live picture from Main hall, faces blurred'); await expect(live).toBeVisible({ timeout: 20_000 }); await expect.poll(() => live.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 20_000 }).toBe(640);
    pc.kill(); await expect(page.getByText('The camera link has stopped')).toBeVisible({ timeout: 45_000 });
  } finally { pc?.kill(); cam.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a forgotten password is fixed with the recovery code, and a second restaurant can be added', async ({ browser }) => {
  const p = await (await browser.newContext()).newPage(); await p.goto('/login'); await p.getByRole('button', { name: 'Use email and password' }).click(); await p.getByRole('link', { name: 'Forgot your password?' }).click(); await expect(p.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await p.getByLabel('Email').fill('lata@example.in'); await p.getByLabel('Recovery code').fill(code); await p.getByLabel('New password').fill('a brand new password'); await p.getByRole('button', { name: 'Save and sign in' }).click();
  expect(await p.getByTestId('recovery-code').textContent()).not.toBe(code); await p.getByLabel('I have saved my recovery code').check(); await p.getByRole('button', { name: 'Open my restaurant' }).click();
  await expect(p.getByRole('heading', { name: 'Get your restaurant ready' })).toBeVisible();
  p.once('dialog', (d) => d.accept('Annapurna Two')); await p.getByRole('button', { name: 'Add another restaurant' }).click(); await expect(p.getByRole('heading', { name: 'Set up your restaurant' })).toBeVisible(); await expect(p.getByLabel('Restaurant name')).toHaveValue('Annapurna Two');
});
