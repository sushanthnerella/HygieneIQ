import { describe, expect, it } from 'vitest';
import { computePay } from '@/lib/payroll';

const off = { pf: { enabled: false, bp: 1200 }, esi: { enabled: false, bp: 75 }, pt: { enabled: false, paise: 20_000 }, overtimeMultiplier: 1 };
const base = { salaryType: 'monthly' as const, salaryPaise: 1_800_000, allowancePaise: 0, daysInMonth: 30, employedDays: 30, presentDays: 26, paidLeaveDays: 2, unpaidLeaveDays: 2, absentDays: 0, overtimeMin: 400, hoursWorked: 0, advancesPaise: [100_000], rules: off };
describe('TC-STF-02 payroll maths', () => {
  it('18,000 x 28/30 + 500 - 1,000 = 16,300', () => {
    expect(computePay(base)).toMatchObject({ payableDays: 28, basePaise: 1_680_000, overtimePaise: 50_000, advancePaise: 100_000, netPaise: 1_630_000 });
  });
  it('statutory deductions apply only when switched on, and are listed', () => {
    const r = computePay({ ...base, rules: { ...off, pf: { enabled: true, bp: 1200 }, pt: { enabled: true, paise: 20_000 } } });
    expect(r.deductions).toEqual([{ label: 'PF', paise: 201_600 }, { label: 'Professional tax', paise: 20_000 }]);
    expect(r.netPaise).toBe(1_630_000 - 221_600);
    expect(computePay(base).deductions).toEqual([]);
  });
  it('someone who joined mid-month is paid for the days employed', () => {
    expect(computePay({ ...base, employedDays: 15, unpaidLeaveDays: 0, overtimeMin: 0, advancesPaise: [] }).netPaise).toBe(900_000);
  });
  it('daily and hourly staff are paid for work done', () => {
    expect(computePay({ ...base, salaryType: 'daily', salaryPaise: 60_000, overtimeMin: 0, advancesPaise: [] }).netPaise).toBe(28 * 60_000);
    expect(computePay({ ...base, salaryType: 'hourly', salaryPaise: 10_000, hoursWorked: 100, paidLeaveDays: 0, overtimeMin: 0, advancesPaise: [] }).netPaise).toBe(1_000_000);
    expect(computePay({ ...base, salaryType: 'hourly', salaryPaise: 10_000, hoursWorked: 100, overtimeMin: 0, advancesPaise: [] }).netPaise).toBe(1_160_000); // plus 2 paid leave days of 8 hours
  });
  it('never pays a negative salary; advances that do not fit wait for next month', () => {
    const r = computePay({ ...base, overtimeMin: 0, advancesPaise: [1_000_000, 900_000] });
    expect(r).toMatchObject({ advancePaise: 1_000_000, advancesUsed: 1, netPaise: 680_000 });
  });
});
