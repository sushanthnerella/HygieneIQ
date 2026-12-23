import { bp } from './money';

export interface BillInput { amountPaise: number; gstBp: number }
export interface TaxRow { gstBp: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }

/** Shares `total` across weights so the parts always add back up exactly (largest remainder). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((r, i) => [r - out[i], i] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1])) { if (left <= 0) break; out[i]++; left--; }
  return out;
}
/**
 * GST bill for a restaurant (intra-state: half CGST, half SGST). The discount and service charge are spread
 * over the GST rates in proportion, tax is rounded per rate, and the total is rounded to the rupee.
 */
export function computeBill(lines: BillInput[], o: { discountPaise?: number; serviceChargeBp?: number } = {}) {
  const subtotalPaise = lines.reduce((s, l) => s + l.amountPaise, 0);
  const discountPaise = Math.min(Math.max(0, o.discountPaise ?? 0), subtotalPaise);
  const serviceChargePaise = bp(subtotalPaise - discountPaise, o.serviceChargeBp ?? 0);
  const rates = [...new Set(lines.map((l) => l.gstBp))].sort((a, b) => a - b);
  const gross = rates.map((r) => lines.filter((l) => l.gstBp === r).reduce((s, l) => s + l.amountPaise, 0));
  const taxable = allocate(subtotalPaise - discountPaise + serviceChargePaise, gross);
  const breakup: TaxRow[] = rates.map((gstBp, i) => { const half = Math.round((taxable[i] * gstBp) / 20_000); return { gstBp, taxablePaise: taxable[i], cgstPaise: half, sgstPaise: half }; });
  const sum = (k: 'taxablePaise' | 'cgstPaise' | 'sgstPaise') => breakup.reduce((s, b) => s + b[k], 0);
  const exact = sum('taxablePaise') + sum('cgstPaise') + sum('sgstPaise');
  const totalPaise = Math.round(exact / 100) * 100;
  return { subtotalPaise, discountPaise, serviceChargePaise, taxablePaise: sum('taxablePaise'), cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'), roundOffPaise: totalPaise - exact, totalPaise, breakup };
}
export const splitEqually = (total: number, ways: number) => allocate(total, Array(ways).fill(1));
