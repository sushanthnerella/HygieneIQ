import { bp } from './money';

export interface PayRules { overtimeMultiplier: number; pf: { enabled: boolean; bp: number }; esi: { enabled: boolean; bp: number }; pt: { enabled: boolean; paise: number } }
export interface PayInput {
  salaryType: 'monthly' | 'daily' | 'hourly'; salaryPaise: number; allowancePaise: number; daysInMonth: number; employedDays: number; presentDays: number; paidLeaveDays: number; unpaidLeaveDays: number; absentDays: number;
  overtimeMin: number; /** Hours on site for hourly staff. */ hoursWorked: number; advancesPaise: number[]; rules: PayRules;
}
export const HOURS_PER_DAY = 8;
interface Day { dayKey: string; status: string; checkInAt: Date | null; checkOutAt: Date | null; workedMin: number | null }
/**
 * Counts each day of the month once. Coming to work beats leave, and approved leave beats a day marked absent.
 * `days` are the days this person was employed; `leave` says whether a day was approved as paid or unpaid.
 */
export function countDays(days: string[], attendance: Day[], leave: (day: string) => 'paid' | 'unpaid' | null) {
  const on = new Map(attendance.map((a) => [a.dayKey, a]));
  const n = { presentDays: 0, paidLeaveDays: 0, unpaidLeaveDays: 0, absentDays: 0, hoursWorked: 0, assumedHoursDays: 0, noRecordDays: 0 };
  for (const d of days) {
    const a = on.get(d), off = leave(d), worked = a?.status === 'present' ? 1 : a?.status === 'half' ? 0.5 : 0;
    n.presentDays += worked;
    if (off === 'paid') n.paidLeaveDays += 1 - worked;
    else if (off === 'unpaid') n.unpaidLeaveDays += 1 - worked;
    else if (a) n.absentDays += 1 - worked;
    else n.noRecordDays++;
    if (!worked) continue;
    if (a!.workedMin !== null) n.hoursWorked += a!.workedMin / 60;
    else if (a!.checkInAt && a!.checkOutAt) n.hoursWorked += (a!.checkOutAt.getTime() - a!.checkInAt.getTime()) / 3_600_000;
    else { n.hoursWorked += HOURS_PER_DAY * worked; n.assumedHoursDays++; } // present, but nobody recorded the times
  }
  return n;
}
/**
 * STF-05. Monthly staff are paid for every day employed except unpaid leave and days marked absent, so weekly offs are paid.
 * PF, ESI and PT are placeholders that stay off until a CA confirms them.
 */
export function computePay(i: PayInput) {
  const payableDays = i.salaryType === 'monthly' ? Math.max(0, i.employedDays - i.unpaidLeaveDays - i.absentDays) : i.presentDays + i.paidLeaveDays;
  const basePaise = Math.round(i.salaryType === 'monthly' ? (i.salaryPaise * payableDays) / i.daysInMonth : i.salaryType === 'daily' ? i.salaryPaise * payableDays : i.salaryPaise * (i.hoursWorked + i.paidLeaveDays * HOURS_PER_DAY));
  const hourly = i.salaryType === 'monthly' ? i.salaryPaise / i.daysInMonth / HOURS_PER_DAY : i.salaryType === 'daily' ? i.salaryPaise / HOURS_PER_DAY : i.salaryPaise;
  const overtimePaise = Math.round((hourly * i.overtimeMin * i.rules.overtimeMultiplier) / 60);
  const deductions: { label: string; paise: number }[] = [];
  if (i.rules.pf.enabled) deductions.push({ label: 'PF', paise: bp(basePaise, i.rules.pf.bp) });
  if (i.rules.esi.enabled) deductions.push({ label: 'ESI', paise: bp(basePaise + overtimePaise + i.allowancePaise, i.rules.esi.bp) });
  if (i.rules.pt.enabled) deductions.push({ label: 'Professional tax', paise: i.rules.pt.paise });
  const grossPaise = basePaise + overtimePaise + i.allowancePaise;
  let left = Math.max(0, grossPaise - deductions.reduce((s, d) => s + d.paise, 0));
  let advancePaise = 0, advancesUsed = 0;
  for (const a of i.advancesPaise) { if (a > left) break; left -= a; advancePaise += a; advancesUsed++; }
  return { payableDays, basePaise, overtimePaise, allowancePaise: i.allowancePaise, grossPaise, deductions, advancePaise, advancesUsed, netPaise: left };
}
