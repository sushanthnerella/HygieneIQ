import { describe, expect, it } from 'vitest';
import { computeBill, splitEqually } from '@/lib/bill';

const line = (amountPaise: number, gstBp = 500) => ({ amountPaise, gstBp });
describe('TC-BILL-01 GST maths', () => {
  it('₹1,000 less 10% at 5% GST is ₹945', () => {
    expect(computeBill([line(100_000)], { discountPaise: 10_000 })).toMatchObject({ subtotalPaise: 100_000, taxablePaise: 90_000, cgstPaise: 2250, sgstPaise: 2250, roundOffPaise: 0, totalPaise: 94_500 });
  });
  it('rounds to the nearest rupee and shows the difference', () => {
    const b = computeBill([line(33_300)]);
    expect(b.cgstPaise).toBe(833);
    expect(b.totalPaise).toBe(35_000);
    expect(b.taxablePaise + b.cgstPaise + b.sgstPaise + b.roundOffPaise).toBe(b.totalPaise);
  });
  it('spreads a discount across GST rates and keeps the breakup consistent', () => {
    const b = computeBill([line(50_000, 500), line(50_000, 1800)], { discountPaise: 9_999 });
    expect(b.breakup.map((x) => x.gstBp)).toEqual([500, 1800]);
    expect(b.breakup.reduce((s, x) => s + x.taxablePaise, 0)).toBe(b.taxablePaise);
    expect(b.taxablePaise).toBe(100_000 - 9_999);
    expect(b.breakup.reduce((s, x) => s + x.cgstPaise, 0)).toBe(b.cgstPaise);
  });
  it('taxes the service charge and shows it separately', () => {
    const b = computeBill([line(100_000)], { serviceChargeBp: 500 });
    expect(b.serviceChargePaise).toBe(5000);
    expect(b.taxablePaise).toBe(105_000);
    expect(b.totalPaise).toBe(110_300);
  });
  it('never goes below zero', () => {
    expect(computeBill([line(10_000)], { discountPaise: 99_999 }).totalPaise).toBe(0);
  });
  it('equal split adds back up to the total', () => {
    expect(splitEqually(10_000, 3)).toEqual([3334, 3333, 3333]);
  });
});
