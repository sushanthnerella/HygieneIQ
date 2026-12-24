import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('TC-MKT-01: AI caption, coupon, mock Instagram feed', async ({ browser }) => {
  const owner = await signIn(browser, 'owner');
  await owner.goto('/app/marketing');
  await owner.getByRole('button', { name: 'New post' }).click();
  const d = owner.getByRole('dialog');
  await d.getByLabel('Dish').selectOption({ label: 'Chicken Dum Biryani' });
  await d.getByLabel('Offer or occasion').fill('Weekend Biryani Offer');
  await d.getByLabel('Coupon').selectOption({ label: 'BIRYANI15' });
  await d.getByRole('button', { name: 'Write caption with AI' }).click();
  await expect(d.getByLabel('Caption')).toHaveValue(/BIRYANI15/);
  await d.getByRole('button', { name: 'Publish now' }).click();
  await expect(owner.getByRole('listitem').filter({ hasText: 'Published' })).toHaveCount(2);
  await owner.getByRole('tab', { name: 'Bring guests back' }).click();
  await owner.getByRole('button', { name: 'We miss you' }).click();
  await owner.getByRole('button', { name: 'See who gets it' }).click();
  await expect(owner.getByText(/did not agree to offers, so they are skipped/)).toBeVisible();
  await owner.getByRole('button', { name: /^Send to \d+ customers$/ }).click();
  await expect(owner.getByText(/skipped without consent/)).toBeVisible();
});

test('TC-PORT-01: a new owner signs up with sample data and downloads a locked export', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Restaurant name').fill('Coastal Kitchen');
  await page.getByLabel('Your name').fill('Latha');
  await page.getByLabel('Mobile number').fill('9876501234');
  await page.getByLabel('Start with sample menu & tables').check();
  await page.getByRole('button', { name: 'Create restaurant' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Open my restaurant' }).click();
  await expect(page.getByRole('heading', { name: 'Main Hall' })).toBeVisible();
  await page.goto('/app/menu');
  await expect(page.getByText('Paneer Butter Masala')).toBeVisible();
  await page.goto('/app/move');
  await page.getByLabel('Passphrase').fill('coastal kitchen move');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download restaurant file' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^hygieneiq-.*\.hiq$/);
});

test('TC-PLT-03: the setup wizard makes tables and QR codes', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Restaurant name').fill('Fresh Start');
  await page.getByLabel('Your name').fill('Om');
  await page.getByLabel('Mobile number').fill('9876505678');
  await page.getByRole('button', { name: 'Create restaurant' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Open my restaurant' }).click();
  await page.getByLabel('City').fill('Pune');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('GSTIN').fill('27ABCDE1234F1Z5');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Add another area' }).click();
  await page.getByLabel('Area').nth(1).fill('Garden');
  await page.getByRole('button', { name: 'Create tables and QR codes' }).click();
  await expect(page.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await page.getByRole('button', { name: /^Table 12/ }).click();
  await expect(page.getByAltText('QR code for table 12')).toBeVisible();
});
