import { expect, test } from '@playwright/test';
import { api, phoneSize, signIn, tableLink } from './helpers';

test('TC-QR-01, ORD-02, ORD-04, ORD-05: customer, waiter and kitchen on separate devices', async ({ browser }) => {
  const [manager, waiter, kitchen] = await Promise.all([signIn(browser, 'manager'), signIn(browser, 'waiter', phoneSize), signIn(browser, 'kitchen')]);
  const customer = await (await browser.newContext({ viewport: phoneSize })).newPage();
  const url = await tableLink(manager, 7);

  const t0 = Date.now();
  await customer.goto(url);
  await expect(customer.getByText('Table 7')).toBeVisible();
  await expect(customer.getByRole('heading', { name: 'Starters' })).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(2500);

  await customer.getByRole('button', { name: 'Add Paneer Tikka' }).click();
  await customer.getByRole('dialog').getByLabel('Half').check();
  await customer.getByLabel('Note for the kitchen').fill('less spicy');
  await customer.getByRole('dialog').getByRole('button', { name: /^Add ₹/ }).click();
  await expect(customer.getByRole('dialog')).toBeHidden();
  for (const d of ['Butter Naan', 'Sweet Lassi']) {
    await customer.getByRole('button', { name: `Add ${d}` }).click();
    await customer.getByRole('dialog').getByRole('button', { name: /^Add ₹/ }).click();
    await expect(customer.getByRole('dialog')).toBeHidden();
  }
  await customer.getByRole('button', { name: /View cart \(3\)/ }).click();
  await customer.getByRole('button', { name: /Place order/ }).click();
  const placed = Date.now();
  await expect(waiter.getByText('Table 7: new order (3 items)')).toBeVisible({ timeout: 3000 });
  expect(Date.now() - placed).toBeLessThan(3000);
  await expect(customer.getByText('Sent to your waiter')).toBeVisible();
  await expect(kitchen.getByText('Table 7')).toBeHidden(); // nothing in the kitchen before the waiter confirms

  await waiter.getByRole('button', { name: 'Accept, I am going' }).click();
  await expect(customer.getByText('Waiter is coming to confirm')).toBeVisible();
  await waiter.getByRole('button', { name: 'Check and confirm' }).click();
  await waiter.getByRole('dialog').getByRole('button', { name: 'Check and confirm' }).click();
  await waiter.getByRole('group', { name: 'Quantity: Butter Naan' }).getByRole('button', { name: 'One more' }).click();
  await waiter.getByRole('button', { name: 'Confirm and send to kitchen' }).click();

  const ticket = kitchen.locator('li.ticket', { hasText: 'Table 7' });
  await expect(ticket).toBeVisible({ timeout: 2000 });
  await expect(ticket).toContainText('2 × Butter Naan');
  await expect(ticket).toContainText('less spicy');
  await expect(customer.getByText('Being prepared')).toBeVisible();
  await ticket.getByRole('button', { name: 'Start preparing' }).click();
  await ticket.getByRole('button', { name: 'Mark ready' }).click();
  await expect(customer.getByText('Ready, on its way')).toBeVisible();
  await waiter.getByRole('dialog').getByRole('button', { name: 'Mark served' }).click();
  await expect(customer.getByText('Served')).toBeVisible();
});

test('TC-MENU-02: sold out shows on the customer phone without a refresh', async ({ browser }) => {
  const manager = await signIn(browser, 'manager');
  const customer = await (await browser.newContext({ viewport: phoneSize })).newPage();
  await customer.goto(await tableLink(manager, 2));
  await expect(customer.getByRole('button', { name: 'Add Kulfi' })).toBeVisible();
  await manager.goto('/app/menu');
  await manager.getByRole('button', { name: 'Mark sold out: Kulfi' }).click();
  await expect(customer.getByRole('button', { name: 'Add Kulfi' })).toBeHidden();
  await expect(customer.getByText('Sold out')).toBeVisible();
  await manager.getByRole('button', { name: 'Mark available: Kulfi' }).click();
  await expect(customer.getByRole('button', { name: 'Add Kulfi' })).toBeVisible();
});

test('screens fit a small phone without sideways scrolling, and buttons stay inside their cards', async ({ browser }) => {
  const small = { width: 340, height: 700 };
  const [manager, waiter] = await Promise.all([signIn(browser, 'manager', small), signIn(browser, 'waiter', small)]);
  await api(manager, '/demo/order', 'POST', { table: 8 });
  const card = waiter.getByRole('region', { name: 'Alerts' }).getByRole('listitem').first();
  await expect(card).toBeVisible();
  const [c, b] = [await card.boundingBox(), await card.getByRole('button', { name: 'Open table' }).boundingBox()];
  expect(b!.x + b!.width).toBeLessThanOrEqual(c!.x + c!.width);
  const wide: string[] = [];
  const check = async (p: typeof manager, path: string) => { await p.goto(path); await expect(p.getByText('Loading…')).toHaveCount(0); const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (over > 0) wide.push(`${path} +${over}`); };
  for (const u of ['/app', '/app/floor', '/app/bills', '/app/closing', '/app/feedback', '/app/menu', '/app/inventory', '/app/compliance', '/app/cameras', '/app/staff', '/app/insights', '/app/marketing', '/app/reports', '/app/setup', '/app/messages', '/app/settings', '/demo']) await check(manager, u);
  for (const u of ['/waiter', '/me', await tableLink(manager, 8)]) await check(waiter, u);
  expect(wide).toEqual([]);
});
