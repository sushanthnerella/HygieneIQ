import { bp } from './money';

export interface PayRules { overtimeMultiplier: number; pf: { enabled: boolean; bp: number }; esi: { enabled: boolean; bp: number }; pt: { enabled: boolean; paise: number } }
export interface PayInput {
  salaryType: 'monthly' | 'daily' | 'hourly'; salaryPaise: number; allowancePaise: number; daysInMonth: number; employedDays: number; presentDays: number; paidLeaveDays: number; unpaidLeaveDays: number; absentDays: number;
  overtimeMin: number; hoursWorked: number; advancesPaise: number[]; rules: PayRules;
}
const HOURS_PER_DAY = 8;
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
