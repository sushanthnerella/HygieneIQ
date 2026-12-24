import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

test.setTimeout(150_000);

type Cam = { id: string; name: string; health: string; suitability: object | null };
test('TC-CAM-01 to 04: real vision service on the demo cameras, live table map and staff override', async ({ browser }) => {
  const manager = await signIn(browser, 'manager');
  await expect.poll(async () => (await api<{ cameras: Cam[] }>(manager, '/cameras')).cameras.every((c) => c.health === 'ok' && c.suitability), { timeout: 60_000 }).toBe(true);
  await manager.goto('/app/cameras');
  await expect(manager.getByText('3 of 3 cameras in use')).toBeVisible();
  await expect(manager.getByLabel('Gloves and masks').first()).toBeDisabled();
  await expect(manager.getByLabel('Table occupied or vacant')).toBeChecked();

  await manager.goto('/app/floor');
  const t4 = manager.getByRole('button', { name: /^4/ });
  await expect(t4).toContainText('Vacant, clean');
  const scene = (state: string) => api(manager, '/demo/scene', 'POST', { camera: 'dining', table: 4, state });
  await scene('people');
  const at = Date.now();
  await expect(t4).toContainText('Occupied', { timeout: 10_000 });
  expect(Date.now() - at).toBeLessThan(10_000);

  // Order, eat, pay; the plates stay on the table.
  await api(manager, '/demo/order', 'POST', { table: 4 });
  type St = { tables: { number: number; session: { id: string } | null }[] };
  const sid = (await api<St>(manager, '/waiter/state')).tables.find((t) => t.number === 4)!.session!.id;
  const o = (await api<{ orders: { id: string }[] }>(manager, `/sessions/${sid}`)).orders[0];
  await api(manager, `/orders/${o.id}/confirm`, 'POST');
  await scene('eating');
  const bill = await api<{ id: string }>(manager, `/sessions/${sid}/bill`, 'POST');
  await api(manager, `/bills/${bill.id}/pay`, 'POST', { method: 'cash' });
  await scene('dirty');
  await expect(t4).toContainText('Needs cleaning');
  await manager.waitForTimeout(8000); // smoothing window
  await api(manager, '/demo/clock', 'POST', { minutes: 4 });
  const history = async () => (await api<{ cleaning: { decisions: number } }>(manager, '/cameras/accuracy')).cleaning.decisions;
  await expect.poll(history, { timeout: 30_000 }).toBeGreaterThan(0); // the vision check looked and saw dishes
  await expect(t4).toContainText('Needs cleaning');
  await scene('clean');
  await expect(t4).toContainText('Vacant, clean', { timeout: 60_000 });

  // Staff have the last word.
  await t4.click();
  await manager.getByRole('button', { name: 'Mark needs cleaning' }).click();
  await expect(t4).toContainText('Needs cleaning');
});

test('TC-CAM-06: a rat at night becomes a blurred, reviewable event and then a task', async ({ browser }) => {
  const manager = await signIn(browser, 'manager');
  await expect.poll(async () => (await api<{ cameras: Cam[] }>(manager, '/cameras')).cameras.every((c) => c.health === 'ok'), { timeout: 60_000 }).toBe(true);
  await api(manager, '/demo/scene', 'POST', { camera: 'store', state: 'rat' });
  await manager.goto('/app/cameras');
  await manager.getByRole('tab', { name: 'Events to review' }).click();
  const card = manager.locator('li', { hasText: 'Small moving object at night' });
  await expect(card.getByText('AI-detected, needs review')).toBeVisible({ timeout: 40_000 });
  await expect(card.getByAltText('Evidence, faces blurred')).toBeVisible();
  await card.getByRole('button', { name: 'Confirm and create task' }).click();
  await expect(card.getByText('confirmed')).toBeVisible();
  await manager.goto('/app/compliance');
  await manager.getByRole('tab', { name: 'Tasks' }).click();
  await expect(manager.getByText('Pest seen on camera')).toBeVisible();
});
