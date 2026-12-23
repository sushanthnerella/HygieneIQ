import { z } from 'zod';
import type { ComplianceDocument } from '@prisma/client';
import { addDays, dayKey, daysBetween, formatDateTime, formatDay, localMinutes, weekday, zonedDayStart } from '@/lib/time';
import { runAi } from '../ai';
import { DOC_TYPES, certificateTask, cleanDates, docTypes, type DocType } from '../ai/ocr';
import { staff } from '../api/router';
import type { Ctx } from '../ctx';
import { bad, conflict, must } from '../errors';
import { decodeDataUrl, fileResponse, readFile, saveFile, sniff } from '../files';
import { sendMessage } from '../messaging';
import { buildPdf, heading, table } from '../pdf';
import { ANY, COMPLY, MANAGE } from '../roles';
import { zDataUrl, zDay, zName, zText } from '../validate';
import { onDaily } from '../schedule';
import { onProvision } from './provision';
import { createTask } from './tasks';

const TEMPLATE_VERSION = '2026.1-draft';
type CheckItem = { key: string; label: string; type: 'bool' | 'temp'; min?: number; max?: number; photoRequired?: boolean };
const CHECKLISTS: { name: string; cadence: string; weekday?: number; dueMin: number; items: CheckItem[] }[] = [
  { name: 'Opening checks', cadence: 'daily', dueMin: 540, items: [
    { key: 'fridge', label: 'Fridge temperature (°C)', type: 'temp', min: 0, max: 5 }, { key: 'freezer', label: 'Freezer temperature (°C)', type: 'temp', min: -30, max: -15 },
    { key: 'handwash', label: 'Handwash station has soap and water', type: 'bool' }, { key: 'surfaces', label: 'Prep surfaces are clean', type: 'bool', photoRequired: true },
    { key: 'pests', label: 'No signs of pests', type: 'bool' }, { key: 'dates', label: 'Nothing past its expiry date', type: 'bool' },
  ] },
  { name: 'Closing checks', cadence: 'daily', dueMin: 1365, items: [
    { key: 'fridge', label: 'Fridge temperature (°C)', type: 'temp', min: 0, max: 5 }, { key: 'covered', label: 'Leftover food is covered and labelled', type: 'bool' },
    { key: 'waste', label: 'Waste is taken out and bins are closed', type: 'bool' }, { key: 'floors', label: 'Floors and drains are washed', type: 'bool' }, { key: 'gas', label: 'Gas is turned off', type: 'bool' },
  ] },
  { name: 'Weekly deep clean', cadence: 'weekly', weekday: 1, dueMin: 1020, items: [
    { key: 'hood', label: 'Exhaust hood is degreased', type: 'bool', photoRequired: true }, { key: 'fridges', label: 'Fridges are emptied and cleaned', type: 'bool' }, { key: 'store', label: 'Dry store is swept and checked for pests', type: 'bool' },
  ] },
];
onProvision(async (c) => {
  for (const [code, d] of Object.entries(DOC_TYPES)) if (code !== 'other') await c.db.obligation.create({ data: { outletId: c.outletId, code, name: d.label, docType: code, frequencyDays: d.every, templateVer: TEMPLATE_VERSION } });
  for (const x of CHECKLISTS) await c.db.checklistTemplate.create({ data: { outletId: c.outletId, ...x } });
});

// ---------- Documents ----------
const label = (t: string) => DOC_TYPES[t as DocType]?.label ?? t;
const docBody = z.object({ type: z.enum(docTypes), title: zName(120), number: zText(60).default(''), issuer: zText(120).default(''), issuedOn: zDay.nullish(), expiresOn: zDay.nullish(), staffId: z.string().nullish(), dataUrl: zDataUrl.optional() });
staff('POST /documents', COMPLY, { feature: 'compliance', body: docBody }, async ({ ctx, body }) => {
  const { dataUrl, ...d } = body;
  if (d.staffId) must(await ctx.db.staff.findUnique({ where: { id: d.staffId } }), 'Staff member not found');
  if ((d.type === 'medical' || d.type === 'fostac') && !d.staffId) throw bad('Choose the staff member this certificate belongs to');
  const f = dataUrl ? await saveFile(ctx, 'compliance_doc', dataUrl, { sensitive: true }) : null;
  return ctx.tx(async (c) => {
    const ob = await c.db.obligation.findFirst({ where: { code: d.type } });
    // Service records (pest control, water test) often have no printed expiry, so the next due date follows the frequency.
    const expiresOn = d.expiresOn ?? (d.issuedOn && ob ? addDays(d.issuedOn, ob.frequencyDays) : null);
    if (d.type !== 'other') await c.db.complianceDocument.updateMany({ where: { type: d.type, staffId: d.staffId ?? null, replaced: false }, data: { replaced: true } });
    const r = await c.db.complianceDocument.create({ data: { ...d, expiresOn, outletId: c.outletId, fileId: f?.id, createdAt: c.now() } });
    if (ob) await c.db.obligation.update({ where: { id: ob.id }, data: { lastDoneOn: d.issuedOn ?? c.today(), nextDueOn: expiresOn } });
    c.emit({ type: 'compliance' });
    return r;
  });
});
staff('POST /documents/ocr', COMPLY, { feature: 'compliance', body: z.object({ dataUrl: zDataUrl }) }, async ({ ctx, body }) => {
  const image = decodeDataUrl(body.dataUrl), mime = sniff(image);
  if (!mime?.startsWith('image/')) throw bad('Take a photo of the certificate to read it. PDFs can be attached but not read.');
  const r = await runAi(ctx, certificateTask, { image, mime });
  return { data: cleanDates(r.data), model: r.model, fallbackUsed: r.fallbackUsed };
});
staff('GET /documents', COMPLY, { feature: 'compliance' }, async ({ ctx }) => {
  const [docs, people] = await Promise.all([ctx.db.complianceDocument.findMany({ where: { replaced: false }, orderBy: { expiresOn: 'asc' } }), ctx.db.staff.findMany({ where: { active: true }, select: { id: true, name: true, isFoodHandler: true } })]);
  const today = ctx.today();
  return { types: Object.entries(DOC_TYPES).map(([key, d]) => ({ key, label: d.label })), staff: people, documents: docs.map((d) => ({ ...d, typeLabel: label(d.type), staffName: people.find((p) => p.id === d.staffId)?.name ?? null, daysLeft: d.expiresOn ? daysBetween(today, d.expiresOn) : null })) };
});
staff('DELETE /documents/:id', MANAGE, { feature: 'compliance' }, async ({ ctx, params }) => {
  const d = await ctx.db.complianceDocument.update({ where: { id: params.id }, data: { replaced: true } });
  await ctx.audit('document.remove', 'ComplianceDocument', d.id, { title: d.title, expiresOn: d.expiresOn });
  ctx.emit({ type: 'compliance' });
});
staff('GET /compliance/calendar', COMPLY, { feature: 'compliance' }, async ({ ctx }) => {
  const obs = await ctx.db.obligation.findMany({ where: { active: true } });
  const today = ctx.today();
  return { templateVersion: TEMPLATE_VERSION, items: obs.map((o) => ({ ...o, daysLeft: o.nextDueOn ? daysBetween(today, o.nextDueOn) : null })).sort((a, b) => (a.daysLeft ?? -1) - (b.daysLeft ?? -1)) };
});
staff('PATCH /obligations/:id', COMPLY, { feature: 'compliance', body: z.object({ frequencyDays: z.number().int().min(1).max(3650).optional(), nextDueOn: zDay.nullable().optional(), active: z.boolean().optional() }) }, ({ ctx, params, body }) => ctx.db.obligation.update({ where: { id: params.id }, data: body }));

async function recipients(c: Ctx) {
  const ms = await c.db.membership.findMany({ where: { active: true, role: { in: ['owner', 'manager'] } }, include: { user: true } });
  return ms.filter((m) => m.user.phone).map((m) => ({ phone: m.user.phone!, name: m.user.name }));
}
export { recipients as managerContacts };
/** One reminder per threshold. A missed day is caught up, because the smallest threshold still ahead is used. */
export async function runReminders(ctx: Ctx) {
  const steps = [...ctx.settings.documentReminderDays].sort((a, b) => a - b);
  const today = ctx.today();
  await ctx.tx(async (c) => {
    const to = await recipients(c);
    for (const d of await c.db.complianceDocument.findMany({ where: { replaced: false, expiresOn: { not: null } } })) {
      const left = daysBetween(today, d.expiresOn!);
      const step = left < 0 ? 'expired' : steps.find((s) => s >= left);
      if (step === undefined) continue;
      const key = `${d.id}:${step}`;
      if (await c.db.jobRun.findFirst({ where: { name: 'doc-reminder', key } })) continue;
      await c.db.jobRun.create({ data: { outletId: c.outletId, name: 'doc-reminder', key } });
      const when = left < 0 ? `expired on ${formatDay(d.expiresOn!)}` : left === 0 ? 'expires today' : `expires in ${left} day${left === 1 ? '' : 's'}`;
      const staffName = d.staffId ? (await c.db.staff.findUnique({ where: { id: d.staffId } }))?.name : null;
      for (const p of to) await sendMessage(c, { channel: 'whatsapp', type: 'compliance_reminder', to: p.phone, toName: p.name, vars: { restaurant: c.outlet.name, title: `${label(d.type)}${staffName ? ` (${staffName})` : ''}`, when }, payload: { documentId: d.id } });
    }
  });
}
onDaily('compliance-reminders', 8, runReminders);

// ---------- Checklists ----------
const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7));
const runKey = (t: { cadence: string }, day: string) => (t.cadence === 'weekly' ? mondayOf(day) : day);
const zAnswer = z.object({ ok: z.boolean().optional(), value: z.number().min(-100).max(300).optional(), note: zText(300).optional(), photo: zDataUrl.optional() });
staff('GET /checklists', ANY, { feature: 'compliance' }, async ({ ctx }) => {
  const day = ctx.today(), min = localMinutes(ctx.now(), ctx.tz);
  const ts = await ctx.db.checklistTemplate.findMany({ where: { active: true }, orderBy: { dueMin: 'asc' } });
  const runs = await ctx.db.checklistRun.findMany({ where: { dayKey: { in: [day, mondayOf(day)] } } });
  const history = await ctx.db.checklistRun.findMany({ orderBy: { submittedAt: 'desc' }, take: 30, include: { template: true } });
  return {
    checklists: ts.map((t) => ({ ...t, today: runs.find((r) => r.templateId === t.id && r.dayKey === runKey(t, day)) ?? null, overdue: t.cadence === 'daily' && min > t.dueMin + t.graceMin })),
    history: history.map((r) => ({ id: r.id, name: r.template.name, dayKey: r.dayKey, submittedAt: r.submittedAt, late: r.late, failed: r.failed, staffName: r.staffName })),
  };
});
staff('POST /checklists/:id/run', ANY, { feature: 'compliance', body: z.object({ answers: z.record(z.string(), zAnswer), clientTime: zText(40).default('') }) }, async ({ ctx, params, body }) => {
  const t = must(await ctx.db.checklistTemplate.findUnique({ where: { id: params.id } }), 'Checklist not found');
  const items = t.items as unknown as CheckItem[];
  const day = ctx.today(), key = runKey(t, day);
  if (await ctx.db.checklistRun.findFirst({ where: { templateId: t.id, dayKey: key } })) throw conflict('This checklist is already done');
  const failed: { item: CheckItem; why: string }[] = [];
  const saved: Record<string, object> = {};
  for (const i of items) {
    const a = body.answers[i.key];
    if (!a || (i.type === 'temp' ? a.value === undefined : a.ok === undefined)) throw bad(`Answer "${i.label}"`);
    if (i.photoRequired && !a.photo) throw bad(`Add a photo for "${i.label}"`);
    if (i.type === 'temp' && ((i.min !== undefined && a.value! < i.min) || (i.max !== undefined && a.value! > i.max))) failed.push({ item: i, why: `Reading ${a.value} °C, should be ${i.min} to ${i.max} °C` });
    if (i.type === 'bool' && !a.ok) failed.push({ item: i, why: a.note || 'Marked as not done' });
    saved[i.key] = { ok: a.ok, value: a.value, note: a.note, photoId: a.photo ? (await saveFile(ctx, 'checklist_photo', a.photo, { imagesOnly: true })).id : undefined };
  }
  return ctx.tx(async (c) => {
    // The time is the server's. What the phone claimed is kept beside it but never used.
    const now = c.now();
    const wrongDay = t.cadence === 'weekly' && t.weekday !== null && weekday(day) !== t.weekday;
    const late = wrongDay || localMinutes(now, c.tz) > t.dueMin + t.graceMin;
    const r = await c.db.checklistRun.create({ data: { outletId: c.outletId, templateId: t.id, dayKey: key, answers: saved, clientTime: body.clientTime, submittedAt: now, late, failed: failed.length, staffId: c.actor!.staffId, staffName: c.actor!.name } });
    for (const f of failed) await createTask(c, { title: `${f.item.type === 'temp' ? `${f.item.label.replace(' (°C)', '')} is out of range` : `Fix: ${f.item.label}`}`, detail: `${t.name}: ${f.why}`, source: 'checklist', sourceId: r.id, severity: f.item.type === 'temp' ? 'high' : 'medium' });
    c.emit({ type: 'compliance' });
    return { id: r.id, late, failed: failed.length };
  });
});
staff('PATCH /checklists/:id', MANAGE, { feature: 'compliance', body: z.object({ dueMin: z.number().int().min(0).max(1439), graceMin: z.number().int().min(0).max(600), active: z.boolean() }).partial() }, ({ ctx, params, body }) => ctx.db.checklistTemplate.update({ where: { id: params.id }, data: body }));

// ---------- Tasks and notices ----------
staff('GET /tasks', ANY, { feature: 'compliance' }, async ({ ctx }) => ({ tasks: await ctx.db.task.findMany({ orderBy: [{ status: 'desc' }, { createdAt: 'desc' }], take: 200 }), now: ctx.now() }));
staff('POST /tasks', COMPLY, { feature: 'compliance', body: z.object({ title: zName(200), detail: zText(1000).default(''), severity: z.enum(['low', 'medium', 'high']).default('medium') }) }, ({ ctx, body }) => createTask(ctx, { ...body, source: 'manual' }));
staff('PATCH /tasks/:id', ANY, { feature: 'compliance', body: z.object({ status: z.enum(['open', 'done']), resolution: zText(1000).default(''), photo: zDataUrl.optional() }) }, async ({ ctx, params, body }) => {
  if (body.status === 'done' && !body.resolution) throw bad('Write what was done to fix it');
  must(await ctx.db.task.findUnique({ where: { id: params.id } }), 'Task not found');
  const f = body.photo ? await saveFile(ctx, 'task_photo', body.photo, { imagesOnly: true }) : null;
  const r = await ctx.db.task.update({ where: { id: params.id }, data: { status: body.status, resolution: body.resolution, resolvedAt: body.status === 'done' ? ctx.now() : null, ...(f ? { fileId: f.id } : {}) } });
  await ctx.audit(`task.${body.status}`, 'Task', r.id, undefined, { title: r.title, resolution: r.resolution });
  ctx.emit({ type: 'compliance' });
  return r;
});
type NoticeItem = { text: string; done: boolean; note: string; fileId?: string };
staff('GET /notices', COMPLY, { feature: 'compliance' }, async ({ ctx }) => ({ notices: (await ctx.db.improvementNotice.findMany({ orderBy: { createdAt: 'desc' } })).map((n) => ({ ...n, daysLeft: daysBetween(ctx.today(), n.deadline) })) }));
staff('POST /notices', COMPLY, { feature: 'compliance', body: z.object({ refNo: zName(60), authority: zText(120).default(''), issuedOn: zDay, deadline: zDay, items: z.array(zName(300)).min(1).max(50) }) }, async ({ ctx, body }) => {
  const r = await ctx.db.improvementNotice.create({ data: { ...body, outletId: ctx.outletId, items: body.items.map((text) => ({ text, done: false, note: '' })), createdAt: ctx.now() } });
  ctx.emit({ type: 'compliance' });
  return r;
});
staff('PATCH /notices/:id/items/:n', COMPLY, { feature: 'compliance', body: z.object({ done: z.boolean(), note: zText(500).default(''), photo: zDataUrl.optional() }) }, async ({ ctx, params, body }) => {
  const f = body.photo ? await saveFile(ctx, 'notice_photo', body.photo, { imagesOnly: true }) : null;
  return ctx.tx(async (c) => {
    const n = must(await c.db.improvementNotice.findUnique({ where: { id: params.id } }), 'Notice not found');
    const items = n.items as unknown as NoticeItem[];
    const it = must(items[Number(params.n)], 'Item not found');
    Object.assign(it, { done: body.done, note: body.note, ...(f ? { fileId: f.id } : {}) });
    c.emit({ type: 'compliance' });
    return c.db.improvementNotice.update({ where: { id: n.id }, data: { items: items as unknown as object, status: items.every((i) => i.done) ? 'closed' : 'open' } });
  });
});
staff('GET /notices/:id/response.pdf', COMPLY, { feature: 'compliance' }, async ({ ctx, params }) => {
  const n = must(await ctx.db.improvementNotice.findUnique({ where: { id: params.id } }), 'Notice not found');
  const items = n.items as unknown as NoticeItem[];
  const photos = await Promise.all(items.map((i) => (i.fileId ? readFile(ctx, i.fileId).catch(() => null) : null)));
  return fileResponse(await buildPdf((d) => {
    d.font('B').fontSize(16).text('Response to improvement notice').font('R').fontSize(10).text(`${ctx.outlet.name}, FSSAI ${ctx.outlet.fssaiNo || 'not entered'}`).text(`Notice ${n.refNo}${n.authority ? ` from ${n.authority}` : ''}. Issued ${formatDay(n.issuedOn)}, reply by ${formatDay(n.deadline)}.`).moveDown();
    items.forEach((i, k) => {
      if (d.y > 620) d.addPage();
      d.font('B').text(`${k + 1}. ${i.text}`).font('R').text(`Status: ${i.done ? 'corrected' : 'in progress'}`).text(i.note || 'No note added.');
      const p = photos[k];
      if (p && ['image/png', 'image/jpeg'].includes(p.file.mime)) d.image(p.data, { fit: [220, 160] });
      d.moveDown();
    });
    d.moveDown(2).text('Signature: ______________________      Date: ______________');
  }), 'application/pdf', `response-${n.refNo}.pdf`, 'no-store');
});

// ---------- Readiness ----------
interface Part { key: string; label: string; points: number; max: number }
/** A transparent checklist of points, not an official rating (CMP-06). */
export async function readiness(c: Ctx) {
  const today = c.today(), reasons: string[] = [], parts: Part[] = [];
  const docs = await c.db.complianceDocument.findMany({ where: { replaced: false } });
  const state = (d?: ComplianceDocument) => (!d ? 'missing' : d.expiresOn && d.expiresOn < today ? 'expired' : d.expiresOn && daysBetween(today, d.expiresOn) <= 30 ? 'soon' : 'ok');
  const required = Object.entries(DOC_TYPES).filter(([, d]) => d.required);
  let p = 0;
  for (const [type, d] of required) {
    const doc = docs.find((x) => x.type === type), s = state(doc), max = 40 / required.length;
    p += s === 'ok' ? max : s === 'soon' ? max / 2 : 0;
    if (s === 'missing') reasons.push(`${d.label} not uploaded`);
    if (s === 'expired') reasons.push(`${d.label} expired`);
    if (s === 'soon') reasons.push(`${d.label} expiring in ${daysBetween(today, doc!.expiresOn!)}d`);
  }
  parts.push({ key: 'documents', label: 'Licences and certificates', points: Math.round(p), max: 40 });

  const handlers = await c.db.staff.findMany({ where: { active: true, isFoodHandler: true } });
  const missing = handlers.filter((h) => !['ok', 'soon'].includes(state(docs.find((d) => d.type === 'medical' && d.staffId === h.id))));
  if (missing.length) reasons.push(`${missing.length} of ${handlers.length} food handlers have no valid medical certificate`);
  parts.push({ key: 'staff', label: 'Staff medical certificates', points: handlers.length ? Math.round((15 * (handlers.length - missing.length)) / handlers.length) : 15, max: 15 });

  const ts = await c.db.checklistTemplate.findMany({ where: { active: true, cadence: 'daily' } });
  const from = addDays(today, -6), born = dayKey(c.outlet.createdAt, c.tz);
  const runs = await c.db.checklistRun.findMany({ where: { dayKey: { gte: from }, templateId: { in: ts.map((t) => t.id) } } });
  const min = localMinutes(c.now(), c.tz);
  let due = 0, got = 0, missed = 0, late = 0;
  const first = runs.map((r) => r.dayKey).sort()[0] ?? today;
  for (let d = [from, born < first ? born : first].sort()[1]; d <= today; d = addDays(d, 1)) for (const t of ts) {
    const r = runs.find((x) => x.templateId === t.id && x.dayKey === d);
    if (!r && d === today && min <= t.dueMin + t.graceMin) continue;
    due++;
    if (!r) missed++; else if (r.late) { late++; got += 0.5; } else got++;
  }
  if (missed) reasons.push(`${missed} of ${due} daily checklists missed in the last 7 days`);
  if (late) reasons.push(`${late} checklist${late > 1 ? 's' : ''} submitted late`);
  parts.push({ key: 'checklists', label: 'Daily checklists, last 7 days', points: due ? Math.round((25 * got) / due) : 25, max: 25 });

  const open = await c.db.task.findMany({ where: { status: 'open' } });
  const over = open.filter((t) => t.dueAt && t.dueAt < c.now()).length, high = open.filter((t) => t.severity === 'high').length;
  if (open.length) reasons.push(`${open.length} open corrective task${open.length > 1 ? 's' : ''}${over ? `, ${over} overdue` : ''}`);
  parts.push({ key: 'tasks', label: 'Corrective tasks', points: Math.max(0, 10 - 2 * over - high), max: 10 });

  const notices = await c.db.improvementNotice.findMany({ where: { status: 'open' } });
  const lateN = notices.some((n) => n.deadline < today);
  if (notices.length) reasons.push(lateN ? 'An improvement notice is past its deadline' : 'An improvement notice is open');
  parts.push({ key: 'notices', label: 'Improvement notices', points: lateN ? 0 : notices.length ? 5 : 10, max: 10 });
  return { score: parts.reduce((s, x) => s + x.points, 0), parts, reasons };
}
staff('GET /compliance/readiness', COMPLY, { feature: 'compliance' }, async ({ ctx }) => ({ ...(await readiness(ctx)), history: (await ctx.db.readinessSnapshot.findMany({ orderBy: { dayKey: 'desc' }, take: 30 })).reverse() }));
onDaily('readiness-snapshot', 23, async (c) => {
  const { score, parts } = await readiness(c);
  await c.db.readinessSnapshot.create({ data: { outletId: c.outletId, dayKey: c.today(), score, breakdown: parts as unknown as object, createdAt: c.now() } });
});

staff('GET /compliance/inspection.pdf', COMPLY, { feature: 'compliance' }, async ({ ctx }) => {
  const c = ctx, o = c.outlet, today = c.today(), from = addDays(today, -29);
  const [r, docs, people, runs, tasks, events, ts, cams] = await Promise.all([
    readiness(c), c.db.complianceDocument.findMany({ orderBy: { createdAt: 'desc' } }), c.db.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' } }), c.db.checklistRun.findMany({ where: { dayKey: { gte: from } }, include: { template: true }, orderBy: { submittedAt: 'desc' } }),
    c.db.task.findMany({ where: { createdAt: { gte: zonedDayStart(from, c.tz) } }, orderBy: { createdAt: 'desc' } }), c.db.visionEvent.findMany({ where: { status: { in: ['confirmed', 'dismissed', 'inconclusive'] }, createdAt: { gte: zonedDayStart(from, c.tz) } }, orderBy: { createdAt: 'desc' }, take: 40 }), c.db.checklistTemplate.findMany(), c.db.camera.findMany(),
  ]);
  const evidence = (await Promise.all(events.filter((e) => e.status === 'confirmed' && e.evidenceFileId).slice(0, 4).map((e) => readFile(c, e.evidenceFileId!).then((f) => ({ e, f }), () => null)))).filter((x) => x !== null);
  const cur = docs.filter((d) => !d.replaced);
  const day = (s: string | null) => (s ? formatDay(s) : '–');
  const status = (d: ComplianceDocument) => (!d.expiresOn ? 'On file' : d.expiresOn < today ? 'EXPIRED' : `Valid, ${daysBetween(today, d.expiresOn)} days left`);
  const pdf = await buildPdf((d) => {
    d.font('B').fontSize(20).fillColor('#17352b').text('Inspection-ready report').fillColor('black').fontSize(12).text(o.name).font('R').fontSize(9);
    d.text([o.address, o.city, o.state].filter(Boolean).join(', ')).text(`FSSAI licence ${o.fssaiNo || 'not entered'}   GSTIN ${o.gstin || 'not entered'}`).text(`Prepared ${formatDateTime(c.now(), c.tz)}, covering ${formatDay(from)} to ${formatDay(today)}`);
    heading(d, `Readiness ${r.score} of 100`);
    d.fontSize(8).fillColor('#555555').text('An internal self-check. Not an official rating or certification.').fillColor('black').moveDown(0.3);
    table(d, [{ head: 'Area', width: 380, get: (x: Part) => x.label }, { head: 'Points', width: 120, align: 'right', get: (x) => `${x.points} of ${x.max}` }], r.parts);
    if (r.reasons.length) { d.font('B').fontSize(9).text('What lowers the score'); d.font('R'); r.reasons.forEach((x) => d.text(`• ${x}`)); }
    heading(d, 'Licences and certificates');
    table(d, [{ head: 'Document', width: 130, get: (x) => label(x.type) }, { head: 'Number', width: 120, get: (x) => x.number || '–' }, { head: 'Issued', width: 80, get: (x) => day(x.issuedOn) }, { head: 'Expires', width: 80, get: (x) => day(x.expiresOn) }, { head: 'Status', width: 105, get: status }], cur.filter((x) => !x.staffId));
    heading(d, 'Staff medical and FoSTaC certificates');
    const cert = (id: string, type: string) => { const x = cur.find((z) => z.staffId === id && z.type === type); return x ? status(x) : 'Not on file'; };
    table(d, [{ head: 'Name', width: 150, get: (p) => p.name }, { head: 'Role', width: 90, get: (p) => p.role }, { head: 'Handles food', width: 75, get: (p) => (p.isFoodHandler ? 'Yes' : 'No') }, { head: 'Medical', width: 100, get: (p) => cert(p.id, 'medical') }, { head: 'FoSTaC', width: 100, get: (p) => cert(p.id, 'fostac') }], people);
    heading(d, 'Checklists, last 30 days');
    table(d, [{ head: 'Checklist', width: 200, get: (t) => t.name }, ...(([['Done', () => true], ['On time', (x) => !x.late], ['Late', (x) => x.late], ['With failures', (x) => x.failed > 0]] as [string, (x: (typeof runs)[number]) => boolean][]).map(([head, f]) => ({ head, width: 78, align: 'right' as const, get: (t: (typeof ts)[number]) => String(runs.filter((x) => x.templateId === t.id && f(x)).length) })))], ts);
    heading(d, 'Recent checklist entries');
    table(d, [{ head: 'Submitted (server time)', width: 160, get: (x) => formatDateTime(x.submittedAt, c.tz) }, { head: 'Checklist', width: 140, get: (x) => x.template.name }, { head: 'By', width: 110, get: (x) => x.staffName }, { head: 'Result', width: 105, get: (x) => [x.late ? 'Late' : 'On time', x.failed ? `${x.failed} failed` : 'all passed'].join(', ') }], runs.slice(0, 20));
    heading(d, 'Pest control and water test records');
    table(d, [{ head: 'Type', width: 130, get: (x) => label(x.type) }, { head: 'Number', width: 130, get: (x) => x.number || '–' }, { head: 'Done on', width: 120, get: (x) => day(x.issuedOn) }, { head: 'Next due', width: 120, get: (x) => day(x.expiresOn) }], docs.filter((x) => x.type === 'pest_control' || x.type === 'water_test').slice(0, 12));
    heading(d, 'Corrective actions');
    table(d, [{ head: 'Raised', width: 95, get: (x) => formatDateTime(x.createdAt, c.tz) }, { head: 'Problem', width: 170, get: (x) => x.title }, { head: 'Status', width: 60, get: (x) => x.status }, { head: 'What was done', width: 190, get: (x) => x.resolution || '–' }], tasks.slice(0, 30));
    heading(d, 'Camera events reviewed by staff');
    d.fontSize(8).fillColor('#555555').text('AI-detected on low-resolution cameras and reviewed by a person. Faces are blurred. No face recognition is used.').fillColor('black').moveDown(0.3);
    table(d, [{ head: 'When', width: 110, get: (x) => formatDateTime(x.createdAt, c.tz) }, { head: 'Camera', width: 110, get: (x) => cams.find((k) => k.id === x.cameraId)?.name ?? '–' }, { head: 'Event', width: 190, get: (x) => x.label }, { head: 'Review', width: 105, get: (x) => x.status }], events);
    for (const x of evidence) if (['image/png', 'image/jpeg'].includes(x.f.file.mime)) { if (d.y > 560) d.addPage(); d.image(x.f.data, { fit: [260, 190] }).fontSize(8).text(`${x.e.label}, ${formatDateTime(x.e.createdAt, c.tz)}`).moveDown(); }
  });
  await c.audit('compliance.report', 'Outlet', c.outletId, undefined, { score: r.score });
  return fileResponse(pdf, 'application/pdf', `inspection-report-${today}.pdf`, 'no-store');
});
