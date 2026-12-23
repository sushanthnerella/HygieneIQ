import type { Ctx } from '../ctx';
import { ctxFor } from '../ctx';
import { hashSecret } from '../crypto';
import { prisma } from '../db';
import { provisionOutlet } from '../modules/provision';
import { checkIn, createStaff } from '../modules/staff';
import { settingsSchema } from '../settings';
import { INGREDIENTS, MENU } from './menu-data';

export const DEMO_NAME = 'Demo Bistro';
export const DEMO_PHONES = { owner: '+919000000001', manager: '+919000000002', cashier: '+919000000003', waiter: '+919000000004', kitchen: '+919000000007' };

/** Sample tables, menu, recipes and ingredients. Shared by the demo and by "start with sample data" at sign-up. */
export async function seedMenuAndTables(ctx: Ctx, withTables = true) {
  await ctx.tx(async (c) => {
    const outletId = c.outletId;
    const ing = new Map<string, string>();
    for (const i of INGREDIENTS) ing.set(i.name, (await c.db.ingredient.create({ data: { outletId, name: i.name, unit: i.unit, costPaise: i.cost, reorderLevel: i.reorder } })).id);
    if (withTables) {
      let n = 0;
      for (const [sort, [name, count, seats]] of ([['Main Hall', 8, 4], ['Terrace', 4, 2]] as const).entries()) {
        const a = await c.db.area.create({ data: { outletId, name, sort } });
        for (let i = 0; i < count; i++) await c.db.diningTable.create({ data: { outletId, areaId: a.id, number: ++n, seats } });
      }
    }
    let at = Date.now() - 100 * 86_400_000;
    for (const [sort, k] of MENU.entries()) {
      const cat = await c.db.category.create({ data: { outletId, name: k.name, nameHi: k.hi, nameTe: k.te, sort } });
      for (const i of k.items) {
        await c.db.menuItem.create({
          data: {
            outletId, categoryId: cat.id, name: i.name, nameHi: i.hi, nameTe: i.te, descEn: i.desc, pricePaise: i.price * 100, gstBp: 500, diet: i.diet, art: i.art, spiceLevel: i.spice ?? 0,
            allergens: i.allergens ?? [], tags: [], menuPeriods: i.periods ?? [], createdAt: new Date((at += 1000)),
            variants: { create: (i.variants ?? []).map(([name, p, recipeMult], s) => ({ outletId, name, pricePaise: p * 100, recipeMult, sort: s })) },
            addOns: { create: (i.addOns ?? []).map(([name, p]) => ({ outletId, name, pricePaise: p * 100 })) },
            recipe: { create: Object.entries(i.recipe).map(([n, qty]) => ({ outletId, ingredientId: ing.get(n)!, qty })) },
          },
        });
      }
    }
  });
}

type Step = (c: Ctx) => Promise<void>;
/** Later modules add their own demo records (history, compliance, cameras ...). */
export const demoSteps: Step[] = [];

const STAFF = [
  ['Meera Reddy', 'manager', DEMO_PHONES.manager, 32000], ['Imran Khan', 'cashier', DEMO_PHONES.cashier, 20000], ['Ravi Kumar', 'waiter', DEMO_PHONES.waiter, 18000], ['Lakshmi Devi', 'waiter', '+919000000005', 18000],
  ['Joseph Mathew', 'waiter', '+919000000006', 17000], ['Chef Arun', 'kitchen', DEMO_PHONES.kitchen, 35000], ['Sunita Yadav', 'kitchen', '+919000000008', 19000], ['Bilal Ahmed', 'kitchen', '+919000000009', 16000],
] as const;

export async function seedDemo(): Promise<string> {
  const old = await prisma.outlet.findFirst({ where: { isDemo: true, name: DEMO_NAME } });
  if (old) return old.id;
  const { outlet } = await provisionOutlet({ restaurantName: DEMO_NAME, ownerName: 'Asha Rao', ownerPhone: DEMO_PHONES.owner, isDemo: true });
  await prisma.user.update({ where: { phone: DEMO_PHONES.owner }, data: { email: 'owner@demobistro.test', passwordHash: hashSecret('demo-bistro-123') } });
  await prisma.membership.updateMany({ where: { outletId: outlet.id, role: 'owner' }, data: { pinHash: hashSecret('9999') } });
  await prisma.outlet.update({
    where: { id: outlet.id },
    data: {
      setupComplete: true, address: 'Plot 21, Road No. 10, Banjara Hills', city: 'Hyderabad', state: 'Telangana', stateCode: '36', phone: '+914023456789', gstin: '36ABCDE1234F1Z5', fssaiNo: '13626012000123', upiVpa: 'demobistro@upi',
      googleReviewUrl: 'https://search.google.com/local/writereview?placeid=DEMO', settings: settingsSchema.parse({ openMin: 480, closeMin: 1410 }),
    },
  });
  const c = await ctxFor(outlet.id);
  await seedMenuAndTables(c);
  for (const [name, role, phone, pay] of STAFF)
    await c.tx((x) => createStaff(x, { name, role, phone, joiningDate: '2025-04-01', salaryType: 'monthly', salaryPaise: pay * 100, isFoodHandler: role === 'kitchen' || role === 'waiter', ...(role === 'manager' ? { pin: '4321' } : {}) }));
  const waiters = await c.db.staff.findMany({ where: { role: 'waiter' }, orderBy: { phone: 'asc' } });
  const tables = await c.db.diningTable.findMany({ orderBy: { number: 'asc' } });
  await c.db.sectionAssignment.createMany({ data: tables.map((t) => ({ outletId: c.outletId, staffId: waiters[t.number <= 4 ? 1 : t.number <= 8 ? 0 : 2].id, tableId: t.id })) });
  for (const s of await c.db.staff.findMany({ where: { phone: { not: '+919000000009' } } })) await checkIn(c, s.id, 'manager');
  for (const step of demoSteps) await step(await ctxFor(outlet.id));
  return outlet.id;
}
