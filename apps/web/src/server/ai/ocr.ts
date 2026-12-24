import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { Ctx } from '../ctx';
import { runAi } from './index';
import type { AiTask } from './provider';

/** Reads text with the Tesseract program. Returns '' when it is not installed; people can always type the fields. */
export function ocrText(img: Buffer): Promise<string> {
  return new Promise((ok) => {
    const p = spawn('tesseract', ['-', '-', '--psm', '6'], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, OMP_THREAD_LIMIT: '2' } });
    const out: Buffer[] = [];
    const kill = setTimeout(() => p.kill(), 20_000);
    p.stdout.on('data', (b: Buffer) => out.push(b));
    p.on('error', () => { clearTimeout(kill); ok(''); });
    p.on('close', () => { clearTimeout(kill); ok(Buffer.concat(out).toString('utf8')); });
    p.stdin.on('error', () => {});
    p.stdin.end(img);
  });
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number): string | null => {
  const yy = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(yy, m - 1, d));
  return yy > 2000 && yy < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const monthEnd = (y: number, m: number) => (m >= 1 && m <= 12 ? iso(y, m, new Date(Date.UTC(y < 100 ? 2000 + y : y, m, 0)).getUTCDate()) : null);
/** Indian labels write day before month. A month alone means its last day. */
export function parseDate(s: string): string | null {
  let m;
  if ((m = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/(\d{1,2})[-/. ]+(\d{1,2})[-/. ]+(20\d{2}|\d{2})\b/))) return iso(+m[3], +m[2], +m[1]);
  if ((m = s.match(/(\d{1,2})[-/. ]*([a-z]{3})[a-z]*[-/., ]+(20\d{2}|\d{2})\b/i)) && MONTHS.includes(m[2].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if ((m = s.match(/\b([a-z]{3})[a-z]*[-/., ]+(20\d{2}|\d{2})\b/i)) && MONTHS.includes(m[1].toLowerCase())) return monthEnd(+m[2], MONTHS.indexOf(m[1].toLowerCase()) + 1);
  if ((m = s.match(/\b(\d{1,2})[-/.](20\d{2})\b/))) return monthEnd(+m[2], +m[1]);
  return null;
}
const EXP = /exp|use ?by|best ?before|valid (up ?to|till|until|thru)|bb[ :]/i;
const MFG = /mfg|mfd|pkd|packed|manufactur/i;
const lines = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

export interface LabelFields { name: string; batchNo: string; expiresOn: string | null }
export function parseLabel(text: string): LabelFields {
  const ls = lines(text);
  const name = ls.find((l) => l.replace(/[^a-z]/gi, '').length >= 5 && /\s|[A-Z]{4}/.test(l) && !EXP.test(l) && !MFG.test(l) && !/batch|lot|net|fssai|lic/i.test(l)) ?? '';
  const batch = text.match(/(?:batch|lot|b\.?\s?no)\.?\s*(?:no\.?|number)?\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{1,19})/i)?.[1] ?? '';
  let expiresOn = ls.filter((l) => EXP.test(l)).map((l) => parseDate(l.slice(l.search(EXP)))).find(Boolean) ?? null;
  const months = text.match(/best before\s+(\d{1,2})\s*months?/i);
  if (!expiresOn && months) {
    const made = ls.filter((l) => MFG.test(l)).map(parseDate).find(Boolean);
    if (made) { const d = new Date(`${made}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + +months[1]); expiresOn = d.toISOString().slice(0, 10); }
  }
  return { name: title(name.replace(/[^\w\s&'.-]/g, '').trim()), batchNo: batch.toUpperCase(), expiresOn };
}

export const DOC_TYPES = {
  fssai_licence: { label: 'FSSAI licence', every: 365, required: true, match: /fssai|food safety and standards|fss act/i },
  water_test: { label: 'Water test', every: 180, required: true, match: /water.*(test|analysis|quality)|potab/i },
  pest_control: { label: 'Pest control', every: 30, required: true, match: /pest|fumigat|rodent/i },
  fire_noc: { label: 'Fire NOC', every: 365, required: true, match: /fire.*(noc|objection|safety)/i },
  trade_licence: { label: 'Trade licence', every: 365, required: true, match: /trade licen[cs]e|municipal/i },
  medical: { label: 'Medical fitness', every: 365, required: false, match: /medical|fitness certificate/i },
  fostac: { label: 'FoSTaC training', every: 730, required: false, match: /fostac|food safety supervisor/i },
  other: { label: 'Other', every: 365, required: false, match: /$^/ },
} as const;
export type DocType = keyof typeof DOC_TYPES;
export const docTypes = Object.keys(DOC_TYPES) as [DocType, ...DocType[]];

export interface CertFields { type: DocType; number: string; issuedOn: string | null; expiresOn: string | null }
export function parseCertificate(text: string): CertFields {
  const ls = lines(text);
  const order: DocType[] = ['fostac', 'medical', 'pest_control', 'water_test', 'fire_noc', 'fssai_licence', 'trade_licence'];
  const find = (re: RegExp) => ls.filter((l) => re.test(l)).map((l) => parseDate(l.slice(l.search(re)))).find(Boolean) ?? null;
  return {
    type: order.find((k) => DOC_TYPES[k].match.test(text)) ?? 'other',
    number: text.match(/\b\d{14}\b/)?.[0] ?? text.match(/(?:licen[cs]e|certificate|report|reg(?:istration)?|noc)\.?\s*(?:no\.?|number)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{1,29})/i)?.[1] ?? '',
    issuedOn: find(/issued|issue date|service date|date of|^date/i), expiresOn: find(/valid (up ?to|till|until|thru)|expir|next (due|service)|renew/i),
  };
}

interface Img { image: Buffer; mime: string }
const zOptDate = z.string().nullable().transform((s) => (s ? parseDate(s) : null)).pipe(z.string().nullable());
const read = async (i: Img) => (i.mime.startsWith('image/') ? ocrText(i.image) : '');
const dateSchema = z.string().nullable();
export const labelTask: AiTask<Img, LabelFields> = {
  name: 'label_ocr', kind: 'vision', maxTokens: 150,
  schema: z.object({ name: z.string().max(120), batchNo: z.string().max(40), expiresOn: dateSchema }),
  prompt: (i) => ({
    system: 'You read food packet labels. Copy only what is printed. Reply with JSON: name (product name), batchNo (batch or lot code, empty if missing), expiresOn (expiry, use-by or best-before date as YYYY-MM-DD, null if missing). Dates on Indian labels are day/month/year. Never use the manufacturing or packing date as the expiry.',
    user: 'Read this label.', images: [i.image.toString('base64')],
  }),
  fallback: async (i) => parseLabel(await read(i)),
};
export const certificateTask: AiTask<Img, CertFields> = {
  name: 'certificate_ocr', kind: 'vision', maxTokens: 200,
  schema: z.object({ type: z.enum(docTypes), number: z.string().max(60), issuedOn: dateSchema, expiresOn: dateSchema }),
  prompt: (i) => ({
    system: `You read Indian restaurant compliance certificates. Copy only what is printed. Reply with JSON: type (one of ${docTypes.join(', ')}), number (licence or certificate number), issuedOn and expiresOn as YYYY-MM-DD or null. Dates are day/month/year.`,
    user: 'Read this certificate.', images: [i.image.toString('base64')],
  }),
  fallback: async (i) => parseCertificate(await read(i)),
};
/** Models sometimes return "" or a different date layout; bring every date back to YYYY-MM-DD or null. */
export const cleanDates = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => (/On$/.test(k) ? [k, zOptDate.parse(v)] : [k, v]))) as T;

/**
 * Exact reader first. Tesseract answers in under a second and never invents digits; in the ADR-101 benchmark a vision
 * model dropped a digit from a licence number without any sign of doubt. The model is asked only when a field is missing.
 */
export async function readLabel(c: Ctx, i: Img) {
  const quick = parseLabel(await read(i));
  if (quick.name && quick.batchNo && quick.expiresOn) return { data: quick, model: 'tesseract', fallbackUsed: false };
  const r = await runAi(c, labelTask, i), d = cleanDates(r.data);
  return { data: { name: d.name || quick.name, batchNo: quick.batchNo || d.batchNo, expiresOn: quick.expiresOn ?? d.expiresOn }, model: r.model, fallbackUsed: r.fallbackUsed };
}
export async function readCertificate(c: Ctx, i: Img) {
  const quick = parseCertificate(await read(i));
  if (quick.type !== 'other' && quick.number && quick.expiresOn) return { data: quick, model: 'tesseract', fallbackUsed: false };
  const r = await runAi(c, certificateTask, i), d = cleanDates(r.data);
  const type = quick.type === 'other' ? d.type : quick.type;
  const number = quick.number || (type === 'fssai_licence' && !/^\d{14}$/.test(d.number) ? '' : d.number); // FSSAI numbers have exactly 14 digits
  return { data: { type, number, issuedOn: quick.issuedOn ?? d.issuedOn, expiresOn: quick.expiresOn ?? d.expiresOn }, model: r.model, fallbackUsed: r.fallbackUsed };
}
