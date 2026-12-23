import { addDays, weekday } from './time';

/** orders[dayKey][hour] = number of orders */
export type HourGrid = Map<string, number[]>;
const DECAY = 0.85; // a week-old day counts 15% less than the week after it
const WEEKS = 8;

/**
 * Seasonal baseline (AI-01): for each weekday and hour, a weighted average of the last 8 weeks, blended with that
 * weekday's total spread over the usual hour shape (this steadies quiet hours), then scaled by the recent trend.
 */
export function predictDay(history: HourGrid, target: string, asOf: string): number[] {
  const open = (d: string) => (history.get(d) ?? []).some((x) => x > 0);
  const same: [number[], number][] = [];
  for (let w = 1; w <= WEEKS + 2 && same.length < WEEKS; w++) {
    const d = addDays(target, -7 * w);
    if (d < asOf && open(d)) same.push([history.get(d)!, DECAY ** w]);
  }
  const out = Array<number>(24).fill(0);
  if (!same.length) return out;
  const wt = same.reduce((s, [, w]) => s + w, 0);
  const cell = out.map((_, h) => same.reduce((s, [g, w]) => s + g[h] * w, 0) / wt);
  const total = cell.reduce((a, b) => a + b, 0);
  const shape = Array<number>(24).fill(0);
  const wkend = (d: string) => [0, 5, 6].includes(weekday(d));
  for (let i = 1; i <= WEEKS * 7; i++) { const d = addDays(asOf, -i); if (open(d) && wkend(d) === wkend(target)) history.get(d)!.forEach((x, h) => (shape[h] += x)); }
  const all = shape.reduce((a, b) => a + b, 0) || 1;
  const sum = (from: number, to: number) => { let s = 0; for (let i = from; i <= to; i++) s += (history.get(addDays(asOf, -i)) ?? []).reduce((a, b) => a + b, 0); return s; };
  const [recent, before] = [sum(1, 14), sum(15, 28)];
  const trend = before ? Math.sqrt(Math.min(1.25, Math.max(0.8, recent / before))) : 1;
  return cell.map((x, h) => (0.65 * x + 0.35 * total * (shape[h] / all)) * trend);
}
/** Mean absolute percentage error over hours that had orders, and the same error weighted by volume. */
export function accuracy(pairs: { predicted: number; actual: number }[]) {
  const busy = pairs.filter((p) => p.actual > 0);
  const abs = pairs.reduce((s, p) => s + Math.abs(p.predicted - p.actual), 0), act = pairs.reduce((s, p) => s + p.actual, 0);
  return { mape: busy.length ? busy.reduce((s, p) => s + Math.abs(p.predicted - p.actual) / p.actual, 0) / busy.length : 0, wape: act ? abs / act : 0, predictedTotal: pairs.reduce((s, p) => s + p.predicted, 0), actualTotal: act };
}
