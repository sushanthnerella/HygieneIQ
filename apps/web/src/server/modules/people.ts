import { z } from 'zod';
import type { Payslip, Staff } from '@prisma/client';
import { fixed2, formatPaise } from '@/lib/money';
import { computePay, countDays } from '@/lib/payroll';
import { addDays, daysBetween, daysInMonth } from '@/lib/time';
import { open, staff } from '../api/router';
import { ctxFor, type Ctx } from '../ctx';
import { hmac, safeEqual } from '../crypto';
import { prisma } from '../db';
import { bad, conflict, forbidden, must, notFound } from '../errors';
import { fileResponse, readFile, saveFile } from '../files';
import { sendMessage } from '../messaging';
import { buildPdf } from '../pdf';
import { ANY, MANAGE, OWNER } from '../roles';
import { zDay, zMonth, zName, zPaise, zText } from '../validate';
import { baseUrl } from './outlet';
import { onProvision } from './provision';

const F = { feature: 'staff' as const };
onProvision(async (c) => {
  await c.db.leaveType.createMany({ data: [{ name: 'Casual leave', paid: true, annualDays: 12 }, { name: 'Sick leave', paid: true, annualDays: 12 }, { name: 'Unpaid leave', paid: false, annualDays: 365 }].map((x) => ({ ...x, outletId: c.outletId })) });
});
const selfId = (c: Ctx) => { if (!c.actor!.staffId) throw forbidden('Only staff members have this page'); return c.actor!.staffId; };

// ---------- Shifts and roster ----------
const zShift = z.object({ name: zName(40), startMin: z.number().int().min(0).max(1439), endMin: z.number().int().min(1).max(1800) });
staff('POST /shifts', MANAGE, { ...F, body: zShift }, ({ ctx, body }) => ctx.db.shift.create({ data: { ...body, outletId: ctx.outletId } }));
staff('DELETE /shifts/:id', MANAGE, F, ({ ctx, params }) => ctx.tx(async (c) => { await c.db.shiftAssignment.deleteMany({ where: { shiftId: params.id } }); await c.db.shift.delete({ where: { id: params.id } }); }));
staff('GET /shifts', MANAGE, F, async ({ ctx, query }) => {
  const day = zDay.catch(ctx.workDay()).parse(query.get('day'));
  const [shifts, roster, att] = await Promise.all([ctx.db.shift.findMany({ orderBy: { startMin: 'asc' } }), ctx.db.shiftAssignment.findMany({ where: { dayKey: day } }), ctx.db.attendance.findMany({ where: { dayKey: day } })]);
  return { day, shifts, roster, attendance: att };
});
staff('PUT /shifts/roster', MANAGE, { ...F, body: z.object({ dayKey: zDay, entries: z.array(z.object({ staffId: z.string(), shiftId: z.string() })).max(300), repeatDays: z.number().int().min(1).max(31).default(1) }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const count = async (k: 'staffId' | 'shiftId') => new Set(body.entries.map((e) => e[k]));
  const [s, h] = [await count('staffId'), await count('shiftId')];
  if ((await c.db.staff.count({ where: { id: { in: [...s] } } })) !== s.size || (await c.db.shift.count({ where: { id: { in: [...h] } } })) !== h.size) throw notFound('Staff member or shift not found');
  for (let i = 0; i < body.repeatDays; i++) {
    const dayKey = addDays(body.dayKey, i);
    await c.db.shiftAssignment.deleteMany({ where: { dayKey } });
    await c.db.shiftAssignment.createMany({ data: body.entries.map((e) => ({ ...e, dayKey, outletId: c.outletId })) });
  }
  c.emit({ type: 'staff' });
}));

// ---------- Attendance ----------
staff('PUT /attendance', MANAGE, { ...F, body: z.object({ staffId: z.string(), dayKey: zDay, status: z.enum(['present', 'half', 'absent']), overtimeMin: z.number().int().min(0).max(960).default(0), workedMin: z.number().int().min(0).max(1440).nullish() }) }, async ({ ctx, body }) => {
  must(await ctx.db.staff.findUnique({ where: { id: body.staffId } }), 'Staff member not found');
  if (body.dayKey > ctx.today()) throw bad('That day has not happened yet');
  const { staffId, dayKey, ...rest } = body, d = { ...rest, workedMin: body.workedMin ?? null };
  const old = await ctx.db.attendance.findUnique({ where: { staffId_dayKey: { staffId, dayKey } } });
  const r = await ctx.db.attendance.upsert({ where: { staffId_dayKey: { staffId, dayKey } }, update: d, create: { outletId: ctx.outletId, staffId, dayKey, ...d, source: 'manager' } });
  // Today's mark also decides who gets orders: present checks them in, absent takes them off shift. Typed hours mean the work is already done.
  if (dayKey === ctx.workDay()) {
    if (d.status !== 'absent' && !old?.checkInAt && d.workedMin === null) await ctx.db.attendance.update({ where: { id: r.id }, data: { checkInAt: ctx.now(), source: 'manager' } });
    if (d.status === 'absent' && r.checkInAt && !r.checkOutAt) await ctx.db.attendance.update({ where: { id: r.id }, data: { checkOutAt: ctx.now() } });
  }
  if (old && old.status !== d.status) await ctx.audit('attendance.change', 'Attendance', r.id, { status: old.status, dayKey }, { status: d.status });
  ctx.emit({ type: 'staff' });
  return r;
});
staff('GET /attendance', MANAGE, F, async ({ ctx, query }) => {
  const month = zMonth.catch(ctx.today().slice(0, 7)).parse(query.get('month'));
  const [people, rows, leaves] = await Promise.all([ctx.db.staff.findMany({ where: { OR: [{ active: true }, { leftOn: { gte: `${month}-01` } }] }, orderBy: { name: 'asc' } }), ctx.db.attendance.findMany({ where: { dayKey: { startsWith: month } } }), ctx.db.leaveRequest.findMany({ where: { status: 'approved', fromDay: { lte: `${month}-31` }, toDay: { gte: `${month}-01` } }, include: { leaveType: true } })]);
  return { month, days: daysInMonth(month), today: ctx.today(), staff: people.map((p) => ({ id: p.id, name: p.name, role: p.role, hourly: p.salaryType === 'hourly' })), rows, leaves: leaves.map((l) => ({ staffId: l.staffId, fromDay: l.fromDay, toDay: l.toDay, paid: l.leaveType.paid })) };
});

// ---------- Leave ----------
async function balances(c: Ctx, staffId: string) {
  const year = c.today().slice(0, 4);
  const [types, used] = await Promise.all([c.db.leaveType.findMany(), c.db.leaveRequest.findMany({ where: { staffId, status: 'approved', fromDay: { startsWith: year } } })]);
  return types.map((t) => { const n = used.filter((u) => u.leaveTypeId === t.id).reduce((s, u) => s + u.days, 0); return { id: t.id, name: t.name, paid: t.paid, annual: t.annualDays, used: n, left: t.annualDays - n }; });
}
staff('GET /leave', ANY, F, async ({ ctx }) => {
  const boss = ['owner', 'manager'].includes(ctx.actor!.role);
  return {
    types: await ctx.db.leaveType.findMany(),
    requests: await ctx.db.leaveRequest.findMany({ where: boss ? {} : { staffId: selfId(ctx) }, include: { staff: { select: { name: true } }, leaveType: true }, orderBy: [{ createdAt: 'desc' }], take: 100 }),
  };
});
staff('POST /leave', ANY, { ...F, body: z.object({ leaveTypeId: z.string(), fromDay: zDay, toDay: zDay, reason: zText(300).default('') }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  const staffId = selfId(c);
  if (body.toDay < body.fromDay) throw bad('The last day is before the first day');
  must(await c.db.leaveType.findUnique({ where: { id: body.leaveTypeId } }), 'Leave type not found');
  if (await c.db.leaveRequest.findFirst({ where: { staffId, status: { in: ['pending', 'approved'] }, fromDay: { lte: body.toDay }, toDay: { gte: body.fromDay } } })) throw conflict('You already asked for leave on some of these days');
  const r = await c.db.leaveRequest.create({ data: { ...body, staffId, outletId: c.outletId, days: daysBetween(body.fromDay, body.toDay) + 1, createdAt: c.now() } });
  c.emit({ type: 'staff' });
  return r;
}));
staff('POST /leave/:id/decide', MANAGE, { ...F, body: z.object({ approve: z.boolean() }) }, ({ ctx, params, body }) => ctx.tx(async (c) => {
  const l = must(await c.db.leaveRequest.findUnique({ where: { id: params.id }, include: { leaveType: true } }), 'Request not found');
  if (l.status !== 'pending') throw conflict('This request was already decided');
  if (l.staffId === c.actor!.staffId) throw forbidden('Someone else must approve your own leave');
  if (body.approve && l.leaveType.paid) {
    const b = (await balances(c, l.staffId)).find((x) => x.id === l.leaveTypeId)!;
    if (b.left < l.days) throw conflict(`Only ${b.left} days of ${b.name.toLowerCase()} left this year`);
  }
  await c.db.leaveRequest.update({ where: { id: l.id }, data: { status: body.approve ? 'approved' : 'rejected', decidedById: c.actor!.userId } });
  await c.audit('leave.decide', 'LeaveRequest', l.id, undefined, { approve: body.approve, days: l.days });
  c.emit({ type: 'staff' });
}));

// ---------- Payroll ----------
staff('POST /advances', MANAGE, { ...F, body: z.object({ staffId: z.string(), amountPaise: zPaise.min(1), note: zText(200).default('') }) }, async ({ ctx, body }) => {
  const s = must(await ctx.db.staff.findUnique({ where: { id: body.staffId } }), 'Staff member not found');
  const r = await ctx.db.advance.create({ data: { ...body, outletId: ctx.outletId, dayKey: ctx.today(), createdAt: ctx.now() } });
  await ctx.audit('payroll.advance', 'Staff', s.id, undefined, { name: s.name, amountPaise: body.amountPaise });
  return r;
});
async function payslipFor(c: Ctx, s: Staff, month: string) {
  const dim = daysInMonth(month), first = `${month}-01`, last = `${month}-${dim}`;
  const [att, leaves, advances] = await Promise.all([
    c.db.attendance.findMany({ where: { staffId: s.id, dayKey: { startsWith: month } } }),
    c.db.leaveRequest.findMany({ where: { staffId: s.id, status: 'approved', fromDay: { lte: last }, toDay: { gte: first } }, include: { leaveType: true } }),
    c.db.advance.findMany({ where: { staffId: s.id, payrollRunId: null, dayKey: { lte: last } }, orderBy: { createdAt: 'asc' } }),
  ]);
  const from = s.joiningDate > first ? s.joiningDate : first, to = s.leftOn && s.leftOn < last ? s.leftOn : last;
  const days = Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(from, i));
  const { hoursWorked, assumedHoursDays, noRecordDays, ...worked } = countDays(days, att, (d) => { const l = leaves.find((x) => x.fromDay <= d && x.toDay >= d); return l ? (l.leaveType.paid ? 'paid' : 'unpaid') : null; });
  const counts = { daysInMonth: dim, employedDays: days.length, ...worked };
  const r = computePay({
    ...counts, salaryType: s.salaryType as 'monthly', salaryPaise: s.salaryPaise, allowancePaise: s.allowancePaise, overtimeMin: att.reduce((n, a) => n + a.overtimeMin, 0),
    hoursWorked, advancesPaise: advances.map((a) => a.amountPaise), rules: c.settings.payroll,
  });
  return { ...counts, ...r, salaryPaise: s.salaryPaise, salaryType: s.salaryType, name: s.name, role: s.role, noRecordDays, assumedHoursDays: s.salaryType === 'hourly' ? assumedHoursDays : 0, advanceIds: advances.slice(0, r.advancesUsed).map((a) => a.id) };
}
type Breakdown = Awaited<ReturnType<typeof payslipFor>>;
staff('POST /payroll', MANAGE, { ...F, body: z.object({ month: zMonth }) }, ({ ctx, body }) => ctx.tx(async (c) => {
  if (body.month > c.today().slice(0, 7)) throw bad('That month has not started');
  const run = await c.db.payrollRun.upsert({ where: { outletId_month: { outletId: c.outletId, month: body.month } }, update: {}, create: { outletId: c.outletId, month: body.month, createdAt: c.now() } });
  if (run.status === 'final') throw conflict('Payroll for this month is already final');
  await c.db.payslip.deleteMany({ where: { runId: run.id } });
  // Everyone who worked here during the month, including people who have since left.
  for (const s of await c.db.staff.findMany({ where: { OR: [{ active: true }, { leftOn: { gte: `${body.month}-01` } }] } })) {
    if (s.joiningDate > `${body.month}-31`) continue;
    const b = await payslipFor(c, s, body.month);
    await c.db.payslip.create({ data: { outletId: c.outletId, runId: run.id, staffId: s.id, breakdown: b as unknown as object, netPaise: b.netPaise } });
  }
  return c.db.payrollRun.findUniqueOrThrow({ where: { id: run.id }, include: { payslips: { include: { staff: { select: { name: true, role: true } } } } } });
}));
staff('GET /payroll', MANAGE, F, async ({ ctx }) => ({ month: ctx.today().slice(0, 7), today: ctx.today(), runs: await ctx.db.payrollRun.findMany({ orderBy: { month: 'desc' }, include: { payslips: { include: { staff: { select: { name: true, role: true } } } } } }), advances: await ctx.db.advance.findMany({ where: { payrollRunId: null }, include: { staff: { select: { name: true } } } }) }));

const slipToken = (c: Ctx, id: string) => `${id}~${hmac(c.outlet.qrSecret, `payslip:${id}`).slice(0, 24)}`;
function payslipPdf(c: Ctx, month: string, b: Breakdown) {
  return buildPdf((d) => {
    const row = (l: string, v: string, f = 'R') => { const y = d.y; d.font(f).text(l, 40, y).text(v, 40, y, { width: 515, align: 'right' }); d.moveDown(0.35); };
    d.font('B').fontSize(16).text(c.outlet.name).font('R').fontSize(10).text([c.outlet.address, c.outlet.city].filter(Boolean).join(', ')).moveDown();
    d.font('B').fontSize(13).text(`Payslip for ${new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`).fontSize(10).moveDown(0.5);
    row('Name', b.name); row('Role', b.role); row('Days in month', String(b.daysInMonth)); row('Days present', String(b.presentDays)); row('Paid leave', String(b.paidLeaveDays)); row('Unpaid leave and absence', String(b.unpaidLeaveDays + b.absentDays)); row('Payable days', String(b.payableDays), 'B');
    d.moveDown(0.5); row('Earnings', '', 'B'); row(`Salary (${formatPaise(b.salaryPaise)} ${b.salaryType})`, fixed2(b.basePaise)); row('Overtime', fixed2(b.overtimePaise)); if (b.allowancePaise) row('Allowance', fixed2(b.allowancePaise));
    d.moveDown(0.5); row('Deductions', '', 'B'); row('Salary advance', fixed2(b.advancePaise)); for (const x of b.deductions) row(`${x.label} (placeholder rate, verify with CA)`, fixed2(x.paise));
    d.moveDown(0.5).fontSize(13); row('Net pay', formatPaise(b.netPaise), 'B');
    d.moveDown().fontSize(8).font('R').fillColor('#555555').text(b.deductions.length ? 'Payroll estimate. Statutory deductions use configured rates and must be verified by a Chartered Accountant.' : 'Payroll estimate. No statutory deductions (PF, ESI, PT) are applied. Verify with a Chartered Accountant.', 40);
  });
}
staff('POST /payroll/:id/finalise', OWNER, F, async ({ ctx, params }) => {
  const run = await ctx.tx(async (c) => {
    const { month } = must(await c.db.payrollRun.findUnique({ where: { id: params.id } }), 'Payroll not found');
    if (c.today() < `${month}-${daysInMonth(month)}`) throw conflict('This month is not over yet. Make it final on the last day or later.', 'month_open');
    const r = await c.db.payrollRun.updateMany({ where: { id: params.id, status: 'draft' }, data: { status: 'final', finalAt: c.now() } });
    const run = must(await c.db.payrollRun.findUnique({ where: { id: params.id }, include: { payslips: { include: { staff: true } } } }), 'Payroll not found');
    if (!r.count) throw conflict('Payroll for this month is already final');
    for (const p of run.payslips) await c.db.advance.updateMany({ where: { id: { in: (p.breakdown as unknown as Breakdown).advanceIds } }, data: { payrollRunId: run.id } });
    await c.audit('payroll.finalise', 'PayrollRun', run.id, undefined, { month: run.month, netPaise: run.payslips.reduce((s, p) => s + p.netPaise, 0) });
    return run;
  });
  for (const p of run.payslips) {
    const f = await saveFile(ctx, 'payslip', await payslipPdf(ctx, run.month, p.breakdown as unknown as Breakdown), { sensitive: true });
    const link = `${baseUrl()}/api/public/payslip/${slipToken(ctx, p.id)}.pdf`;
    await ctx.tx(async (c) => {
      await c.db.payslip.update({ where: { id: p.id }, data: { fileId: f.id } });
      await sendMessage(c, { channel: 'whatsapp', type: 'payslip', to: p.staff.phone, toName: p.staff.name, link, vars: { name: p.staff.name, month: run.month, net: formatPaise(p.netPaise), link } });
    });
  }
  ctx.emit({ type: 'staff' });
});
async function slipFile(c: Ctx, p: Payslip & { run: { month: string } }) {
  const pdf = p.fileId ? (await readFile(c, p.fileId)).data : await payslipPdf(c, p.run.month, p.breakdown as unknown as Breakdown);
  return fileResponse(pdf, 'application/pdf', `payslip-${p.run.month}.pdf`, 'no-store');
}
staff('GET /payslips/:file', ANY, F, async ({ ctx, params }) => {
  const id = params.file.replace(/\.pdf$/, '');
  const boss = ['owner', 'manager'].includes(ctx.actor!.role);
  const p = must(await ctx.db.payslip.findFirst({ where: { id, ...(boss ? {} : { staffId: selfId(ctx), run: { status: 'final' } }) }, include: { run: true } }), 'Payslip not found');
  return slipFile(ctx, p);
});
open('GET /public/payslip/:token', 'public', { rate: { max: 30, windowSec: 60 } }, async ({ params }) => {
  const [id, sig] = params.token.replace(/\.pdf$/, '').split('~');
  const p = await prisma.payslip.findUnique({ where: { id }, include: { run: true } });
  if (!p) throw notFound('Payslip not found');
  const c = await ctxFor(p.outletId);
  if (!safeEqual(slipToken(c, id), `${id}~${sig}`)) throw notFound('Payslip not found');
  return slipFile(c, p);
});

// ---------- Self service and metrics ----------
staff('GET /me/staff', ANY, F, async ({ ctx }) => {
  const id = selfId(ctx), month = ctx.workDay().slice(0, 7);
  const [att, requests, payslips, roster] = await Promise.all([
    ctx.db.attendance.findMany({ where: { staffId: id, dayKey: { startsWith: month } }, orderBy: { dayKey: 'desc' } }), ctx.db.leaveRequest.findMany({ where: { staffId: id }, include: { leaveType: true }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ctx.db.payslip.findMany({ where: { staffId: id, run: { status: 'final' } }, include: { run: true }, orderBy: { run: { month: 'desc' } } }), ctx.db.shiftAssignment.findMany({ where: { staffId: id, dayKey: { gte: ctx.workDay() } }, include: { shift: true }, orderBy: { dayKey: 'asc' }, take: 14 }),
  ]);
  const today = att.find((a) => a.dayKey === ctx.workDay());
  return { onShift: !!today?.checkInAt && !today.checkOutAt, attendance: att, balances: await balances(ctx, id), requests, roster: roster.map((r) => ({ dayKey: r.dayKey, name: r.shift.name, startMin: r.shift.startMin, endMin: r.shift.endMin })), payslips: payslips.map((p) => ({ id: p.id, month: p.run.month, netPaise: p.netPaise })) };
});
/** STF-09: attendance, orders served and how fast alerts were accepted. Nothing here comes from cameras. */
export async function staffMetrics(c: Ctx, from: string, to: string) {
  const range = c.dayRange(from, to);
  const [people, att, orders, alerts] = await Promise.all([
    c.db.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' } }), c.db.attendance.findMany({ where: { dayKey: { gte: from, lte: to }, status: { not: 'absent' } } }),
    c.db.order.groupBy({ by: ['confirmedByStaffId'], where: { confirmedAt: range, ticket: { status: 'SERVED' } }, _count: true }), c.db.alert.findMany({ where: { kind: 'new_order', ackAt: { not: null }, createdAt: range } }),
  ]);
  return people.map((p) => {
    const mine = alerts.filter((a) => a.ackByStaffId === p.id).map((a) => (a.ackAt!.getTime() - a.createdAt.getTime()) / 1000);
    return { id: p.id, name: p.name, role: p.role, daysPresent: att.filter((a) => a.staffId === p.id).reduce((s, a) => s + (a.status === 'half' ? 0.5 : 1), 0), ordersServed: orders.find((o) => o.confirmedByStaffId === p.id)?._count ?? 0, averageAckSec: mine.length ? Math.round(mine.reduce((a, b) => a + b, 0) / mine.length) : null };
  });
}
staff('GET /staff/metrics', MANAGE, F, async ({ ctx, query }) => {
  const to = zDay.catch(ctx.workDay()).parse(query.get('to')), from = zDay.catch(addDays(to, -29)).parse(query.get('from'));
  return { from, to, staff: await staffMetrics(ctx, from, to) };
});
