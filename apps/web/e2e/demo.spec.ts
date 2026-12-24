import { expect, test, type Locator, type Page } from '@playwright/test';

test.setTimeout(170_000);

/** Kitchen and manager frames are drawn at half size, which Playwright's own click misjudges. This moves the real mouse to where the button is on screen. */
async function tap(page: Page, frame: string, target: Locator) {
  await expect(target).toBeVisible();
  const f = page.locator(`iframe[name="hiq-${frame}"]`);
  await f.scrollIntoViewIfNeeded();
  await target.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(250);
  const box = (await f.boundingBox())!, r = await target.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await page.mouse.click(box.x + r.x / 2, box.y + r.y / 2);
}

test('M11 full demo: four live views, camera, time, messages, from order to rating', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await page.goto('/');
  await page.getByRole('link', { name: 'Open Demo Bistro' }).click();
  const [customer, waiter, kitchen, manager] = ['customer', 'waiter', 'kitchen', 'manager'].map((n) => page.frameLocator(`iframe[name="hiq-${n}"]`));
  await expect(customer.getByText('Table 4')).toBeVisible({ timeout: 15_000 });
  await expect(waiter.getByText('Ravi Kumar')).toBeVisible();
  await expect(kitchen.getByRole('heading', { name: /Kitchen/ })).toBeVisible();
  await expect(manager.getByRole('heading', { name: 'Tables', exact: true })).toBeVisible();

  // Table 5 is in Ravi's section. Order there from the customer's phone, in Telugu for a moment.
  await page.getByLabel('Table', { exact: true }).last().selectOption('5');
  await expect(customer.getByText('Table 5')).toBeVisible();
  await customer.getByLabel('Language').selectOption('te');
  await expect(customer.getByText('పనీర్ టిక్కా')).toBeVisible();
  await customer.getByRole('combobox').selectOption('en');
  await expect(customer.getByText('Popular here').first()).toBeVisible();
  await customer.getByRole('button', { name: 'Add Paneer Butter Masala' }).click();
  await customer.getByRole('dialog').getByRole('button', { name: /^Add ₹/ }).click();
  await customer.getByRole('button', { name: /View cart/ }).click();
  await expect(customer.getByRole('dialog').getByText('Goes well with')).toBeVisible();
  await customer.getByRole('button', { name: /Place order/ }).click();
  await expect(waiter.getByText('Table 5: new order (1 item)')).toBeVisible();

  // Nobody answers: it moves to another waiter, then to the manager.
  await page.getByRole('button', { name: '+1 min' }).click();
  await expect(waiter.getByText('Table 5: new order (1 item)')).toBeHidden();
  await page.getByRole('button', { name: '+1 min' }).click();
  await expect(manager.getByText('Table 5: new order (1 item)')).toBeVisible();
  await tap(page, 'manager', manager.getByRole('button', { name: 'Open table' }).first());
  await tap(page, 'manager', manager.getByRole('button', { name: 'Check and confirm' }));
  await tap(page, 'manager', manager.getByRole('button', { name: 'Confirm and send to kitchen' }));
  const tk = kitchen.locator('li.ticket', { hasText: 'Table 5' });
  await tap(page, 'kitchen', tk.getByRole('button', { name: 'Start preparing' }));
  await page.getByRole('button', { name: '+15 min' }).click();
  await expect(tk.getByText('Late')).toBeVisible();
  await tap(page, 'kitchen', tk.getByRole('button', { name: 'Mark ready' }));
  await tap(page, 'manager', manager.getByRole('button', { name: 'Mark served' }));
  await tap(page, 'manager', manager.getByRole('button', { name: 'Make the bill' }));
  await customer.getByRole('button', { name: /^Pay ₹/ }).click();
  await customer.getByRole('button', { name: 'Pay successfully' }).click();
  await customer.getByRole('link', { name: 'Rate your meal' }).click();
  await expect(customer.getByRole('group', { name: 'Paneer Butter Masala' })).toBeVisible();
  await customer.getByLabel('Overall: 5, Excellent').check({ force: true });
  await customer.getByRole('button', { name: 'Send feedback' }).click();
  await expect(customer.getByText('Thank you for your feedback')).toBeVisible();

  // The camera sees the dishes, then the cleared table.
  await expect(page.getByRole('button', { name: 'Simulate table vacated' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Simulate table vacated' }).click();
  await expect(page.getByRole('region', { name: 'Table' }).getByText('Needs cleaning')).toBeVisible();
  await page.waitForTimeout(8000);
  await page.getByRole('button', { name: '+1 min' }).click();
  await page.getByRole('button', { name: 'Table is cleared' }).click();
  await expect(page.getByRole('region', { name: 'Table' }).getByText('Vacant, clean')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('li[data-channel="voice_call"]').first()).toContainText('Table 5');
});
