import { it } from 'vitest';
export * from '../helpers';
export const addDaysISO = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Smallest thing the server accepts as a photo. */
export const PHOTO = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')}`;
/** A requirement that is known not to work yet (docs/PRD_TEST_REPORT.md). It is run, and must fail: fixing it turns this red until it becomes a normal `it`. */
export const stillOpen = (title: string, fn: () => Promise<void>) => it.fails(`[STILL OPEN] ${title}`, fn);
