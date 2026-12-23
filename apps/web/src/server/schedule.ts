import type { Ctx } from './ctx';

type Job = (c: Ctx) => Promise<unknown>;
export const minuteJobs: Job[] = [];
export const dailyJobs: { name: string; hour: number; run: Job }[] = [];
/** Runs for every restaurant on each slow tick (15 s). */
export const onMinute = (f: Job) => void minuteJobs.push(f);
/** Runs once per restaurant per local day, on the first tick at or after `hour`. */
export const onDaily = (name: string, hour: number, run: Job) => void dailyJobs.push({ name, hour, run });
