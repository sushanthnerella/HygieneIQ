import { expect, test } from '@playwright/test';
import { api, phoneSize, signIn, tableLink } from './helpers';

test('TC-BILL-02, BILL-03, FB-01: bill on the phone, WhatsApp copy, mock UPI, dish ratings, table needs cleaning', async ({ browser }) => {
  const manager = await signIn(browser, 'manager');
  const customer = await (await browser.newContext({ viewport: phoneSize })).newPage();
  await customer.goto(await tableLink(manager, 5));
  for (const d of ['Masala Dosa', 'Filter Coffee']) {
    await customer.getByRole('button', { name: `Add ${d}` }).click();
    await customer.getByRole('dialog').getByRole('button', { name: /^Add ₹/ }).click();
    await expect(customer.getByRole('dialog')).toBeHidden();
  }
  await customer.getByRole('button', { name: /View cart/ }).click();
  await customer.getByRole('button', { name: /Place order/ }).click();
  await expect(customer.getByText('Sent to your waiter')).toBeVisible();

  // Kitchen steps through the API; the screens for them are covered in order-flow.spec.ts.
  type St = { tables: { number: number; state: string; session: { id: string } | null }[] };
  const table = async () => (await api<St>(manager, '/waiter/state')).tables.find((t) => t.number === 5)!;
  const sid = (await table()).session!.id;
  const o = (await api<{ orders: { id: string }[] }>(manager, `/sessions/${sid}`)).orders[0];
  const { ticketId } = await api<{ ticketId: string }>(manager, `/orders/${o.id}/confirm`, 'POST');
  for (const status of ['PREPARING', 'READY', 'SERVED']) await api(manager, `/tickets/${ticketId}/status`, 'POST', { status });

  await customer.getByRole('button', { name: 'View bill' }).click();
  await expect(customer.getByText('GSTIN 36ABCDE1234F1Z5')).toBeVisible();
  await expect(customer.getByText('₹179', { exact: true })).toBeVisible(); // 170 + 4.25 + 4.25, rounded
  await customer.getByLabel('Send this bill to WhatsApp').fill('9848012345');
  await customer.getByRole('button', { name: 'Send bill' }).click();
  await expect(customer.getByText('Bill sent on WhatsApp')).toBeVisible();
  await manager.goto('/app/messages');
  await expect(manager.locator('li[data-type="bill"]').first()).toContainText('+919848012345');

  await customer.getByRole('button', { name: /Pay ₹179 with UPI/ }).click();
  await customer.getByRole('button', { name: 'Make it fail' }).click();
  await expect(customer.getByText('Payment failed')).toBeVisible();
  await customer.getByRole('button', { name: 'Pay successfully' }).click();
  await expect(customer.getByText('Payment received')).toBeVisible();
  expect((await table()).state).toBe('vacated_needs_cleaning');
  await expect(manager.locator('li[data-type="feedback_request"]').first()).toBeVisible();

  await customer.getByRole('link', { name: 'Rate your meal' }).click();
  await expect(customer.getByRole('group', { name: 'Masala Dosa' })).toBeVisible();
  await expect(customer.getByRole('group', { name: 'Filter Coffee' })).toBeVisible();
  await expect(customer.getByRole('group', { name: 'Paneer Tikka' })).toHaveCount(0);
  await customer.getByLabel('Masala Dosa: 5, Excellent').check({ force: true });
  await customer.getByLabel('Overall: 2, Not good').check({ force: true });
  await customer.getByRole('button', { name: 'Send feedback' }).click();
  await expect(customer.getByRole('link', { name: 'You can also review us on Google' })).toBeVisible();
  await manager.goto('/app/floor');
  await expect(manager.getByText('Low rating: 2 of 5')).toBeVisible();
});

test('TC-BILL-03: waiter takes cash from the table panel', async ({ browser }) => {
  const waiter = await signIn(browser, 'waiter2', phoneSize);
  await waiter.getByRole('button', { name: /^3/ }).click();
  await waiter.getByRole('button', { name: 'Seat guests and take an order' }).click();
  await waiter.getByRole('button', { name: 'Add items' }).click();
  await waiter.getByRole('button', { name: 'Add Dal Tadka' }).click();
  await waiter.getByRole('button', { name: 'Send to kitchen' }).click();
  await expect(waiter.getByText('In the kitchen').first()).toBeVisible();
  await waiter.getByRole('button', { name: 'Make the bill' }).click();
  await waiter.getByRole('button', { name: 'Cash', exact: true }).click();
  await expect(waiter.getByText('Paid in cash. Table closed.')).toBeVisible();
});
