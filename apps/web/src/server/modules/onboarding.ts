import { staff } from '../api/router';
import { MANAGE } from '../roles';

/** The getting-started list. Each step is worked out from the restaurant's own records, so nobody has to tick anything. */
staff('GET /onboarding', MANAGE, {}, async ({ ctx: c }) => {
  const [dishes, tables, people, papers, cameras, orders, bills] = await Promise.all([
    c.db.menuItem.count({ where: { archived: false } }), c.db.diningTable.count({ where: { active: true } }), c.db.staff.count({ where: { active: true } }),
    c.db.complianceDocument.count(), c.db.camera.count(), c.db.order.count(), c.db.bill.count({ where: { status: 'PAID' } }),
  ]);
  const o = c.outlet;
  const steps = [
    { key: 'details', done: !!(o.address && o.phone), optional: false }, { key: 'menu', done: dishes > 0, optional: false }, { key: 'tables', done: tables > 0, optional: false },
    { key: 'staff', done: people > 0, optional: false }, { key: 'upi', done: !!o.upiVpa, optional: false }, { key: 'order', done: orders > 0 && bills > 0, optional: false },
    { key: 'papers', done: papers > 0, optional: true }, ...(c.features.cameras ? [{ key: 'cameras', done: cameras > 0, optional: true }] : []),
  ];
  return { steps, left: steps.filter((s) => !s.done && !s.optional).length };
});
