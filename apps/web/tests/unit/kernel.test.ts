import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, hashSecret, verifySecret } from '@/server/crypto';
import { addDays, dayKey, financialYear, localMinutes, zonedDayStart } from '@/lib/time';
import { formatPaise, rupees } from '@/lib/money';
import { handleApi } from '@/server/api';

describe('M0 kernel', () => {
  it('encrypts with a random IV and detects tampering', () => {
    const c = encrypt('acct 123');
    expect(c).not.toContain('123');
    expect(encrypt('acct 123')).not.toBe(c);
    expect(decrypt(c)).toBe('acct 123');
    const last = c.at(-3) === 'A' ? 'B' : 'A';
    expect(() => decrypt(c.slice(0, -3) + last + c.slice(-2))).toThrow();
  });
  it('hashes secrets', () => {
    const h = hashSecret('4321');
    expect(verifySecret('4321', h)).toBe(true);
    expect(verifySecret('1234', h)).toBe(false);
  });
  it('computes restaurant-local days in IST, not UTC', () => {
    const d = new Date('2026-12-23T20:00:00Z'); // 01:30 on the 24th in India
    expect(dayKey(d, 'Asia/Kolkata')).toBe('2026-12-24');
    expect(localMinutes(d, 'Asia/Kolkata')).toBe(90);
    expect(zonedDayStart('2026-12-24', 'Asia/Kolkata').toISOString()).toBe('2026-12-23T18:30:00.000Z');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('uses the Indian April-March financial year', () => {
    expect(financialYear('2026-12-24')).toBe('2026-27');
    expect(financialYear('2027-03-31')).toBe('2026-27');
    expect(financialYear('2027-04-01')).toBe('2027-28');
  });
  it('formats paise in the Indian grouping', () => {
    expect(formatPaise(12345650)).toBe('₹1,23,456.50');
    expect(formatPaise(26000)).toBe('₹260');
    expect(rupees('260.50')).toBe(26050);
  });
  it('boots: health endpoint reports a migrated database', async () => {
    const res = await handleApi(new Request('http://localhost/api/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, db: true, mode: 'cloud' });
  });
  it('unknown API routes return JSON 404', async () => {
    expect((await handleApi(new Request('http://localhost/api/nope'))).status).toBe(404);
  });
});
