import { addDays, weekday, zonedTime } from '@/lib/time';
import type { Ctx } from '../ctx';
import { encrypt } from '../crypto';
import { INGREDIENTS } from './menu-data';
import { rng, seedHistory } from './history';

/** Table centres in the rendered dining room; matches TABLES in services/vision/app/scene.py. */
const DEMO_TABLES: Record<string, [number, number, number]> = { 1: [118, 172, 46], 2: [318, 168, 46], 3: [520, 172, 46], 4: [110, 286, 62], 5: [322, 290, 62], 6: [536, 286, 62] };
/** Everything the demo restaurant has besides its menu: order history, stock, papers, checklists, attendance. */
export async function seedOperations(ctx: Ctx) {
  await seedHistory(ctx, 90);
  const rand = rng(7), today = ctx.today(), outletId = ctx.outletId;
  await ctx.tx(async (c) => {
    // ---------- Stock ----------
    const ings = await c.db.ingredient.findMany();
    for (const s of INGREDIENTS) {
      const i = ings.find((x) => x.name === s.name)!, code = s.name.slice(0, 2).toUpperCase();
      const parts: [number, number][] = s.shelf <= 6 ? [[0.35, s.shelf], [0.65, s.shelf + 3]] : [[1, s.shelf]];
      for (const [k, [share, life]] of parts.entries()) {
        const q = Math.round(s.stock * share);
        const b = await c.db.stockBatch.create({ data: { outletId, ingredientId: i.id, batchNo: `${code}${100 + Math.floor(rand() * 800)}`, qtyIn: q, qtyLeft: q, costPaise: s.cost, expiresOn: addDays(today, life), supplier: ['Heritage Foods', 'Metro Wholesale', 'Rythu Bazaar'][k % 3], receivedAt: c.inSec(-86400 * 2) } });
        await c.db.stockMovement.create({ data: { outletId, ingredientId: i.id, batchId: b.id, type: 'in', qty: q, reason: 'purchase', costPaise: q * s.cost, createdAt: c.inSec(-86400 * 2) } });
      }
    }
    for (const [name, qty, reason, ago] of [['Tomatoes', 1800, 'spoiled', 3], ['Milk', 1500, 'expired', 5], ['Fresh cream', 300, 'expired', 9], ['Fish', 600, 'spoiled', 12]] as const) {
      const i = ings.find((x) => x.name === name)!;
      await c.db.stockMovement.create({ data: { outletId, ingredientId: i.id, type: 'waste', qty, reason, costPaise: qty * i.costPaise, createdAt: c.inSec(-86400 * ago) } });
    }
    // ---------- Papers ----------
    const doc = (type: string, title: string, number: string, issued: number, expires: number, staffId?: string) => c.db.complianceDocument.create({ data: { outletId, type, title, number, issuedOn: addDays(today, issued), expiresOn: addDays(today, expires), staffId, createdAt: c.now() } });
    await doc('fssai_licence', 'FSSAI licence', '13626012000123', -350, 15); await doc('water_test', 'Water test', 'WT-2291', -60, 120); await doc('pest_control', 'Pest control', 'PC-5581', -18, 12);
    await doc('fire_noc', 'Fire NOC', 'FN/HYD/7781', -200, 165); await doc('trade_licence', 'Trade licence', 'GHMC-TL-40992', -240, 125);
    for (const o of await c.db.obligation.findMany()) { const d = await c.db.complianceDocument.findFirst({ where: { type: o.code } }); if (d) await c.db.obligation.update({ where: { id: o.id }, data: { lastDoneOn: d.issuedOn, nextDueOn: d.expiresOn } }); }
    const people = await c.db.staff.findMany({ orderBy: { phone: 'asc' } });
    for (const [i, p] of people.filter((x) => x.isFoodHandler).entries()) { if (i !== 3) await doc('medical', 'Medical fitness', `MF-${310 + i}`, -120 - i * 9, 245 - i * 40, p.id); if (p.role === 'kitchen' && i !== 5) await doc('fostac', 'FoSTaC training', `FT-${8800 + i}`, -300, 430, p.id); }
    // ---------- Checklists, 30 days ----------
    const cooks = people.filter((p) => p.role === 'kitchen'), templates = await c.db.checklistTemplate.findMany();
    for (let n = 30; n >= 1; n--) for (const t of templates) {
      const day = addDays(today, -n);
      if (t.cadence === 'weekly' ? weekday(day) !== 1 : rand() < 0.04) continue;
      const late = rand() < 0.08, who = cooks[Math.floor(rand() * cooks.length)];
      const items = t.items as unknown as { key: string; type: string; min?: number; max?: number }[];
      await c.db.checklistRun.create({ data: { outletId, templateId: t.id, dayKey: day, answers: Object.fromEntries(items.map((i) => [i.key, i.type === 'temp' ? { value: i.max === 5 ? 3 + Math.round(rand() * 2) / 2 : -18 } : { ok: true }])), submittedAt: zonedTime(day, t.dueMin + (late ? t.graceMin + 40 : -20 + Math.floor(rand() * 40)), c.tz), late, staffId: who.id, staffName: who.name } });
    }
    await c.db.task.create({ data: { outletId, title: 'Fridge temperature is out of range', detail: 'Opening checks: Reading 9 °C, should be 0 to 5 °C', source: 'checklist', severity: 'high', status: 'done', resolution: 'Door seal replaced, now 3 °C', createdAt: c.inSec(-86400 * 6), resolvedAt: c.inSec(-86400 * 6 + 7200) } });
    await c.db.task.create({ data: { outletId, title: 'Check a customer’s hygiene complaint', detail: 'Table was sticky when we sat down', source: 'feedback', severity: 'medium', status: 'open', dueAt: c.inSec(3600 * 20), createdAt: c.inSec(-3600 * 4) } });
    // ---------- Shifts, attendance, leave ----------
    const [morning, evening] = [await c.db.shift.create({ data: { outletId, name: 'Morning', startMin: 480, endMin: 960 } }), await c.db.shift.create({ data: { outletId, name: 'Evening', startMin: 900, endMin: 1410 } })];
    for (let n = 0; n < 7; n++) await c.db.shiftAssignment.createMany({ data: people.map((p, i) => ({ outletId, staffId: p.id, shiftId: i % 2 ? morning.id : evening.id, dayKey: addDays(today, n) })) });
    for (const [i, p] of people.entries()) for (let n = 45; n >= 1; n--) {
      const day = addDays(today, -n);
      if (weekday(day) === (i % 5) + 1) continue; // weekly off
      const x = rand(), start = i % 2 ? 480 : 900;
      await c.db.attendance.create({ data: { outletId, staffId: p.id, dayKey: day, status: x < 0.02 ? 'absent' : x < 0.05 ? 'half' : 'present', checkInAt: x < 0.02 ? null : zonedTime(day, start + Math.floor(rand() * 12), c.tz), checkOutAt: x < 0.02 ? null : zonedTime(day, start + 490, c.tz), overtimeMin: rand() < 0.06 ? 60 : 0 } });
    }
    const [casual, sick] = await c.db.leaveType.findMany({ where: { paid: true }, orderBy: { name: 'asc' } });
    const waiters = people.filter((p) => p.role === 'waiter');
    await c.db.leaveRequest.create({ data: { outletId, staffId: waiters[2].id, leaveTypeId: casual.id, fromDay: addDays(today, 5), toDay: addDays(today, 6), days: 2, reason: 'Sister’s wedding', createdAt: c.now() } });
    await c.db.leaveRequest.create({ data: { outletId, staffId: waiters[1].id, leaveTypeId: sick.id, fromDay: addDays(today, -20), toDay: addDays(today, -20), days: 1, reason: 'Fever', status: 'approved', createdAt: c.inSec(-86400 * 21) } });
    await c.db.advance.create({ data: { outletId, staffId: waiters[0].id, amountPaise: 200_000, note: 'Festival advance', dayKey: addDays(today, -10), createdAt: c.inSec(-86400 * 10) } });
    // ---------- Three demo cameras. Pictures come from the vision service's rendered rooms. ----------
    const tables = await c.db.diningTable.findMany({ orderBy: { number: 'asc' } });
    const cam = (name: string, role: string, source: string, detections: string[]) => c.db.camera.create({ data: { outletId, name, role, sourceType: 'demo', sourceEnc: encrypt(source), detections } });
    const dining = await cam('Dining hall', 'dining', 'dining', ['table_occupancy', 'table_clean']);
    for (const [n, [x, y, w]] of Object.entries(DEMO_TABLES)) await c.db.cameraZone.create({ data: { outletId, cameraId: dining.id, kind: 'table', tableId: tables[+n - 1].id, polygon: [[x - w * 1.5, y - w * 0.95], [x + w * 1.5, y - w * 0.95], [x + w * 1.5, y + w * 0.95], [x - w * 1.5, y + w * 0.95]].map((p) => p.map((v) => Math.max(0, Math.round(v)))) } });
    const kitchen = await cam('Kitchen line', 'kitchen', 'kitchen', ['people_count', 'head_cover', 'cleaning_activity']);
    await c.db.cameraZone.create({ data: { outletId, cameraId: kitchen.id, kind: 'zone', label: 'Cooking line', polygon: [[20, 150], [620, 150], [620, 470], [20, 470]] } });
    await cam('Store and back door', 'wash', 'store', ['night_pest']);
    // ---------- One finished promotion ----------
    const coupon = await c.db.coupon.create({ data: { outletId, code: 'BIRYANI15', kind: 'percent', value: 1500, minBillPaise: 50_000 } });
    const biryani = await c.db.menuItem.findFirst({ where: { name: 'Chicken Dum Biryani' } });
    await c.db.instagramPost.create({ data: { outletId, title: 'Weekend Biryani Offer', menuItemId: biryani?.id, caption: 'Weekend plans? Our Hyderabadi dum biryani is ready. Show the code BIRYANI15 when you pay.', hashtags: ['#biryani', '#hyderabadfood', '#DemoBistro'], couponId: coupon.id, status: 'published', publishedAt: c.inSec(-86400 * 2), externalId: 'mock-ig-seed', createdAt: c.inSec(-86400 * 2) } });
    // ---------- Customers who agreed to offers, and some who did not ----------
    for (let i = 0; i < 24; i++) await c.db.customer.create({ data: { outletId, phone: `+9198480${String(10000 + i * 37)}`, name: ['Kiran', 'Divya', 'Suresh', 'Fatima', 'Arjun', 'Neha', 'Rahul', 'Swathi'][i % 8], consentTransactional: true, consentMarketing: i % 3 !== 0, consentAt: c.now(), visits: 1 + (i % 6), lastVisitAt: c.inSec(-86400 * (3 + i * 3)), birthday: i % 5 === 0 ? today.slice(5) : '' } });
  });
}
