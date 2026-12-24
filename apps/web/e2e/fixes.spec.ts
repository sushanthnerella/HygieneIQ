import { expect, test, type Page } from '@playwright/test';
import { api, phoneSize, signIn, tableLink } from './helpers';

interface Dish { id: string; name: string; available: boolean; variants: { id: string; name: string; recipeMult: number }[] }
let manager: Page, dishes: Dish[];
const dish = (n: string) => dishes.find((d) => d.name === n)!;
const load = async () => { dishes = (await api<{ categories: { items: Dish[] }[] }>(manager, '/menu')).categories.flatMap((c) => c.items); };
test.beforeAll(async ({ browser }) => { manager = await signIn(browser, 'manager'); await load(); });
const guest = async (browser: import('@playwright/test').Browser, n: number) => { const g = await (await browser.newContext({ viewport: phoneSize })).newPage(); await g.goto(await tableLink(manager, n)); return g; };
const add = async (g: Page, name: string) => { await g.getByRole('button', { name: new RegExp(name) }).first().click(); await g.getByRole('dialog').getByRole('button', { name: /add/i }).last().click(); await expect(g.getByRole('dialog')).toHaveCount(0); };

test('QR-03: a dish that sells out in the cart is marked, removed with one tap, and the rest is ordered', async ({ browser }) => {
  const g = await guest(browser, 9); await add(g, 'Gulab Jamun'); await add(g, 'Sweet Lassi'); await g.getByRole('button', { name: /View cart/ }).click();
  await api(manager, `/menu/items/${dish('Gulab Jamun').id}`, 'PATCH', { available: false });
  const cart = g.getByRole('dialog'); await expect(cart.getByText('Not available any more')).toBeVisible(); await expect(cart.getByRole('button', { name: /Place order/ })).toBeDisabled();
  await cart.getByRole('button', { name: 'Remove Gulab Jamun' }).click(); await cart.getByRole('button', { name: /Place order/ }).click();
  await expect(g.getByText('Sent to your waiter')).toBeVisible(); await api(manager, `/menu/items/${dish('Gulab Jamun').id}`, 'PATCH', { available: true });
});
test('ORD-11: when everything is cancelled, the manager frees the table with one tap', async () => {
  const { tables } = await api<{ tables: { id: string; number: number }[] }>(manager, '/tables'), t = tables.find((x) => x.number === 10)!;
  const { sessionId } = await api<{ sessionId: string }>(manager, '/sessions', 'POST', { tableId: t.id }); await api(manager, `/sessions/${sessionId}/orders`, 'POST', { items: [{ menuItemId: dish('Sweet Lassi').id, qty: 1 }] });
  await manager.goto('/app/floor'); await manager.getByRole('button', { name: /^10/ }).click(); const d = manager.getByRole('dialog').first();
  await d.getByRole('button', { name: 'Cancel Sweet Lassi' }).click(); await manager.getByLabel('Reason').fill('Guest left'); await manager.getByRole('button', { name: 'Cancel item' }).click();
  await expect(d.getByText('Cancelled', { exact: true })).toBeVisible(); await expect(d.getByRole('button', { name: 'Make the bill' })).toHaveCount(0);
  await d.getByRole('button', { name: 'Guests left, free this table' }).click(); await expect(manager.getByRole('button', { name: /^10.*Vacant, clean/ })).toBeVisible();
});
test('MENU-07: opening a dish and saving it changes nothing, and the portion can be edited', async () => {
  const sizes = async () => { await load(); return dish('Chicken Dum Biryani').variants.map((v) => [v.id, v.name, v.recipeMult]); }, before = await sizes();
  expect(before.some((v) => v[2] !== 1)).toBe(true); await manager.goto('/app/menu'); const open = () => manager.getByRole('button', { name: 'Edit: Chicken Dum Biryani' }).click();
  await open(); await manager.getByRole('button', { name: 'Save dish' }).click(); await expect(manager.getByRole('dialog')).toHaveCount(0); expect(await sizes()).toEqual(before);
  await open(); await manager.getByLabel('Sizes: portion of the recipe').last().fill('3'); await manager.getByRole('button', { name: 'Save dish' }).click(); await expect(manager.getByRole('dialog')).toHaveCount(0); expect((await sizes()).at(-1)![2]).toBe(3);
});
test('BILL-05 and BILL-08: guests pay their own share; the owner reopens a closed day', async ({ browser }) => {
  const g = await guest(browser, 11); await add(g, 'Sweet Lassi'); await g.getByRole('button', { name: /View cart/ }).click(); await g.getByRole('button', { name: /Place order/ }).click(); await expect(g.getByText('Sent to your waiter')).toBeVisible();
  const { tables } = await api<{ tables: { number: number; session: { id: string } | null }[] }>(manager, '/waiter/state'), sid = tables.find((x) => x.number === 11)!.session!.id;
  const { orders } = await api<{ orders: { id: string }[] }>(manager, `/sessions/${sid}`); await api(manager, `/orders/${orders[0].id}/confirm`, 'POST', {}); const bill = await api<{ id: string }>(manager, `/sessions/${sid}/bill`, 'POST', {});
  await api(manager, `/bills/${bill.id}/split`, 'POST', { mode: 'equal', ways: 2 }); await expect(g.getByText('Share 1 of 2')).toBeVisible(); await expect(g.getByRole('link', { name: 'Pay with UPI' })).toHaveCount(2); await expect(g.getByRole('button', { name: /with UPI/ })).toHaveCount(0);
  const owner = await signIn(browser, 'owner'); await api(owner, '/closing', 'POST', { openingCashPaise: 0, countedCashPaise: 0 });
  await api(manager, `/bills/${bill.id}/pay`, 'POST', { method: 'cash' }); await owner.goto('/app/closing'); await expect(owner.getByText('Money was taken or refunded after this day was closed')).toBeVisible();
  owner.once('dialog', (d) => d.accept('Late table')); await owner.getByRole('button', { name: 'Reopen this day' }).click(); await expect(owner.getByRole('button', { name: 'Close the day' })).toBeVisible();
});
