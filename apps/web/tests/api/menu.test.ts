import { beforeAll, describe, expect, it } from 'vitest';
import { addItem, anon, setClock, tenant, type Tenant } from '../helpers';

let t: Tenant;
const pub = async () => (await anon.get(`/public/menu/${t.tables[0].qrToken}`)).body;
type I = { name: string; soldOut: boolean };
const find = (m: { categories: { items: I[] }[] }, n: string) => m.categories.flatMap((c) => c.items).find((i) => i.name === n);
beforeAll(async () => { t = await tenant('Menu House', 2); });

describe('TC-MENU-01 menu CRUD', () => {
  it('shows variants, add-ons, GST and veg badge to customers', async () => {
    await addItem(t, 'Paneer Tikka', 260, {
      diet: 'veg', gstBp: 500, spiceLevel: 2, allergens: ['milk'],
      variants: [{ name: 'Half', pricePaise: 16000 }, { name: 'Full', pricePaise: 26000 }], addOns: [{ name: 'Extra mint', pricePaise: 2000 }],
    });
    expect(find(await pub(), 'Paneer Tikka')).toMatchObject({
      diet: 'veg', pricePaise: 26000, gstBp: 500, soldOut: false, allergens: ['milk'],
      variants: [{ name: 'Half', pricePaise: 16000 }, { name: 'Full', pricePaise: 26000 }], addOns: [{ name: 'Extra mint', pricePaise: 2000 }],
    });
  });
  it('replaces variants on edit and rejects negative prices', async () => {
    const i = await addItem(t, 'Lassi', 80, { variants: [{ name: 'Small', pricePaise: 5000 }] });
    const r = await t.owner.patch(`/menu/items/${i.id}`, { variants: [{ name: 'Small', pricePaise: 6000 }, { name: 'Large', pricePaise: 9000 }] });
    expect(r.body.variants.map((v: { name: string }) => v.name)).toEqual(['Small', 'Large']);
    expect((await t.owner.patch(`/menu/items/${i.id}`, { pricePaise: -5 })).status).toBe(400);
  });
  it('archives rather than deletes, so old bills keep their item', async () => {
    const i = await addItem(t, 'Old Dish', 80);
    expect((await t.owner.del(`/menu/items/${i.id}`)).status).toBe(200);
    expect(find(await pub(), 'Old Dish')).toBeUndefined();
  });
});

describe('TC-MENU-02 availability', () => {
  it('shows Sold Out as soon as the manager toggles it', async () => {
    const i = await addItem(t, 'Fish Fry', 320, { diet: 'nonveg' });
    expect(find(await pub(), 'Fish Fry')!.soldOut).toBe(false);
    await t.owner.patch(`/menu/items/${i.id}`, { available: false });
    expect(find(await pub(), 'Fish Fry')!.soldOut).toBe(true);
  });
  it('MENU-03: hides breakfast-only items at dinner', async () => {
    await addItem(t, 'Idli', 60, { menuPeriods: ['breakfast'] });
    await setClock(t.outletId, '2026-12-24T09:00:00+05:30');
    expect(find(await pub(), 'Idli')).toBeDefined();
    await setClock(t.outletId, '2026-12-24T20:00:00+05:30');
    expect(find(await pub(), 'Idli')).toBeUndefined();
  });
});
