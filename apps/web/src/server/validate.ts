import { z } from 'zod';

export const zPhone = z.string().transform((s) => s.replace(/[\s-]/g, '')).transform((s) => (/^0?\d{10}$/.test(s) ? `+91${s.slice(-10)}` : /^91\d{10}$/.test(s) ? `+${s}` : s))
  .refine((s) => (s.startsWith('+91') ? /^\+91[6-9]\d{9}$/ : /^\+[1-9]\d{9,14}$/).test(s), 'Enter a valid mobile number');
export const zGstin = z.string().trim().toUpperCase().refine((s) => s === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s), 'GSTIN should look like 36ABCDE1234F1Z5');
export const zFssai = z.string().trim().refine((s) => s === '' || /^\d{14}$/.test(s), 'FSSAI number has 14 digits');
export const zPaise = z.number().int().min(0).max(100_000_000);
export const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-24').refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'That date does not exist');
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-12');
export const zPin = z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits');
export const zText = (max = 200) => z.string().trim().max(max);
export const zName = (max = 100) => z.string().trim().min(1, 'Required').max(max);
export const zDataUrl = z.string().regex(/^data:[a-z]+\/[a-z0-9.+-]+;base64,/, 'Choose a file').max(11_500_000, 'File is too large (max 8 MB)');
