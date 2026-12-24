import { z } from 'zod';
import { staff } from '../api/router';
import type { Ctx, Role } from '../ctx';
import { encrypt, hashSecret } from '../crypto';
import { conflict, forbidden, must, notFound } from '../errors';
import { ANY, MANAGE } from '../roles';
import { zDay, zName, zPaise, zPhone, zPin, zText } from '../validate';
import { createOtp } from './auth';

const roles = ['manager', 'cashier', 'waiter', 'kitchen', 'consultant'] as const;
const body = z.object({
  name: zName(), role: z.enum(roles), phone: zPhone, joiningDate: z.union([z.literal(''), zDay]), salaryType: z.enum(['monthly', 'daily', 'hourly']),
  salaryPaise: zPaise, allowancePaise: zPaise, bankDetails: zText(300), isFoodHandler: z.boolean(), active: z.boolean(), leftOn: z.union([z.literal(''), zDay]), pin: zPin,
});
type Body = z.infer<typeof body>;

/** Only an owner can create, promote to, or change a manager. */
function guard(c: Ctx, ...rs: (string | undefined)[]) {
  if (c.actor?.role !== 'owner' && rs.some((r) => r === 'manager' || r === 'owner')) throw forbidden('Only the owner can add or change managers');
}
const hide = <T extends { bankEnc: string }>({ bankEnc, ...s }: T) => ({ ...s, hasBankDetails: !!bankEnc });

export async function createStaff(c: Ctx, b: Partial<Body> & Pick<Body, 'name' | 'role' | 'phone'>) {
  const { pin, bankDetails, ...d } = b;
  const user = await c.db.user.upsert({ where: { phone: d.phone }, update: {}, create: { name: d.name, phone: d.phone } });
  if (await c.db.membership.findFirst({ where: { userId: user.id } })) throw conflict('Someone with this phone number already works here');
  await c.db.membership.create({ data: { userId: user.id, outletId: c.outletId, role: d.role, pinHash: pin ? hashSecret(pin) : null } });
  const s = await c.db.staff.create({
    data: { ...d, isFoodHandler: d.isFoodHandler ?? d.role === 'kitchen', userId: user.id, outletId: c.outletId, bankEnc: bankDetails ? encrypt(bankDetails) : '' },
  });
  await c.audit('staff.create', 'Staff', s.id, undefined, { name: s.name, role: s.role });
  c.emit({ type: 'staff' });
  return s;
}
staff('POST /staff', MANAGE, { feature: 'staff', body: body.partial().required({ name: true, role: true, phone: true }) }, async ({ ctx, body: b }) => {
  guard(ctx, b.role);
  return hide(await ctx.tx((c) => createStaff(c, b)));
});
staff('GET /staff', MANAGE, { feature: 'staff' }, async ({ ctx }) => ({ staff: (await ctx.db.staff.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] })).map(hide) }));

staff('PATCH /staff/:id', MANAGE, { feature: 'staff', body: body.omit({ phone: true }).partial() }, ({ ctx, params, body: b }) => ctx.tx(async (c) => {
  const old = must(await c.db.staff.findUnique({ where: { id: params.id } }), 'Staff member not found');
  guard(c, old.role, b.role);
  const { pin, bankDetails, ...d } = b;
  // The last working day decides their final pay. Today, unless the manager says otherwise; cleared if they come back.
  if (d.active === true) d.leftOn = '';
  else if (d.active === false && old.active) d.leftOn ||= c.workDay();
  const s = await c.db.staff.update({ where: { id: old.id }, data: { ...d, ...(bankDetails !== undefined ? { bankEnc: bankDetails ? encrypt(bankDetails) : '' } : {}) } });
  await c.db.membership.updateMany({ where: { userId: old.userId! }, data: { role: d.role, active: d.active, ...(pin ? { pinHash: hashSecret(pin) } : {}) } });
  if (d.role && d.role !== old.role) await c.audit('staff.role_change', 'Staff', s.id, { name: old.name, role: old.role }, { name: s.name, role: s.role });
  if (d.active !== undefined && d.active !== old.active) await c.audit(d.active ? 'staff.activate' : 'staff.deactivate', 'Staff', s.id, { active: old.active }, { active: s.active });
  if (d.salaryPaise !== undefined && d.salaryPaise !== old.salaryPaise) await c.audit('staff.salary_change', 'Staff', s.id, { salaryPaise: old.salaryPaise }, { salaryPaise: s.salaryPaise });
  c.emit({ type: 'staff' });
  return hide(s);
}));
/** Lets staff sign in when the restaurant has no SMS provider or no internet. */
staff('POST /staff/:id/login-code', MANAGE, { feature: 'staff' }, async ({ ctx, params }) => {
  const s = must(await ctx.db.staff.findUnique({ where: { id: params.id } }), 'Staff member not found');
  guard(ctx, s.role);
  await ctx.audit('staff.login_code', 'Staff', s.id, undefined, { name: s.name });
  return { code: await createOtp(s.phone), phone: s.phone, minutes: 10 };
});
export type StaffRole = Role;

// ---------- Sections and check-in (order routing depends on both) ----------
staff('PUT /staff/:id/tables', MANAGE, { feature: 'staff', body: z.object({ tableIds: z.array(z.string()).max(200) }) }, ({ ctx, params, body: b }) => ctx.tx(async (c) => {
  must(await c.db.staff.findUnique({ where: { id: params.id } }), 'Staff member not found');
  if ((await c.db.diningTable.count({ where: { id: { in: b.tableIds } } })) !== new Set(b.tableIds).size) throw notFound('Table not found');
  await c.db.sectionAssignment.deleteMany({ where: { staffId: params.id } });
  await c.db.sectionAssignment.createMany({ data: [...new Set(b.tableIds)].map((tableId) => ({ staffId: params.id, tableId, outletId: c.outletId })) });
  c.emit({ type: 'staff' });
}));
staff('GET /sections', MANAGE, { feature: 'staff' }, async ({ ctx }) => ({ sections: await ctx.db.sectionAssignment.findMany({ select: { staffId: true, tableId: true } }) }));

/** Private, loopback and link-local addresses count as the restaurant network. */
export const isLan = (ip: string) => ip === 'local' || /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd]|::ffff:(127|10|192\.168)\.)/.test(ip);
export async function checkIn(c: Ctx, staffId: string, source: 'self' | 'manager') {
  const dayKey = c.workDay();
  const a = await c.db.attendance.upsert({
    where: { staffId_dayKey: { staffId, dayKey } }, update: { checkInAt: undefined, checkOutAt: null, status: 'present' },
    create: { outletId: c.outletId, staffId, dayKey, checkInAt: c.now(), source },
  });
  if (!a.checkInAt) await c.db.attendance.update({ where: { id: a.id }, data: { checkInAt: c.now(), source } });
  c.emit({ type: 'staff' });
}
export async function checkOut(c: Ctx, staffId: string) {
  const a = await c.db.attendance.findUnique({ where: { staffId_dayKey: { staffId, dayKey: c.workDay() } } });
  if (!a?.checkInAt || a.checkOutAt) throw conflict('Not checked in');
  await c.db.attendance.update({ where: { id: a.id }, data: { checkOutAt: c.now() } });
  c.emit({ type: 'staff' });
}
const me = (c: Ctx) => { if (!c.actor!.staffId) throw forbidden('Only staff members can check in'); return c.actor!.staffId; };
staff('POST /attendance/check-in', ANY, {}, async ({ ctx, ip }) => {
  if (ctx.settings.attendanceLanOnly && !isLan(ip)) throw forbidden('Connect to the restaurant Wi-Fi to check in');
  await checkIn(ctx, me(ctx), 'self');
});
staff('POST /attendance/check-out', ANY, {}, ({ ctx }) => checkOut(ctx, me(ctx)));
