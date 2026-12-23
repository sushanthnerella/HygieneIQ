import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCertificate, parseDate, parseLabel, ocrText } from '@/server/ai/ocr';

describe('label and certificate text parsing', () => {
  it.each([['2027-01-05', '2027-01-05'], ['05/01/2027', '2027-01-05'], ['5-1-27', '2027-01-05'], ['11-Dec-2026', '2026-12-11'], ['DEC 2026', '2026-12-31'], ['11/2026', '2026-11-30'], ['31/02/2027', null], ['hello', null]])('%s', (a, b) => expect(parseDate(a)).toBe(b));
  it('prefers the expiry line over the packing date', () => {
    expect(parseLabel('AMUL BUTTER\nPkd 01/11/2026\nUse by 30/04/2027\nLot: AB-77')).toMatchObject({ name: 'Amul Butter', batchNo: 'AB-77', expiresOn: '2027-04-30' });
  });
  it('works out "best before N months" from the packing date', () => {
    expect(parseLabel('SUGAR\nMFG 10/06/2026\nBest before 12 months from manufacture').expiresOn).toBe('2027-06-10');
  });
  it('leaves unreadable fields empty instead of guessing', () => {
    expect(parseLabel('smudge')).toMatchObject({ batchNo: '', expiresOn: null });
  });
  it('recognises certificate types', () => {
    expect(parseCertificate('Drinking water analysis report\nReport No: W12\nDate 01/09/2026')).toMatchObject({ type: 'water_test', number: 'W12', issuedOn: '2026-09-01' });
  });
  it('reads the bundled photos through Tesseract', async () => {
    const read = (f: string) => ocrText(fs.readFileSync(`tests/fixtures/${f}`));
    expect(parseLabel(await read('label-paneer.jpg'))).toMatchObject({ name: expect.stringMatching(/paneer/i), batchNo: 'B42', expiresOn: '2027-01-05' });
    expect(parseCertificate(await read('cert-fssai.jpg'))).toMatchObject({ type: 'fssai_licence', number: '13626012000123', expiresOn: '2027-01-07' });
    expect(parseCertificate(await read('cert-pest.jpg'))).toMatchObject({ type: 'pest_control', expiresOn: '2026-12-11' });
  });
});
