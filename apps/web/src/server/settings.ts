import { z } from 'zod';

/** Rates are placeholders for the restaurant's CA / consultant to verify (ADR-006). */
export const settingsSchema = z.object({
  defaultGstBp: z.number().int().min(0).max(4000).default(500),
  serviceChargeBp: z.number().int().min(0).max(2000).default(0),
  discountApprovalBp: z.number().int().min(0).max(10_000).default(1000),
  ackTimeoutSec: z.number().int().min(3).max(600).default(60),
  callAlerts: z.boolean().default(true),
  kdsSlaMin: z.number().int().min(1).max(120).default(15),
  seatedNoOrderMin: z.number().int().min(1).max(60).default(5),
  needsCleaningAlertMin: z.number().int().min(1).max(60).default(3),
  vacateSeconds: z.number().int().min(5).max(300).default(30),
  expiryAlertDays: z.number().int().min(1).max(60).default(3),
  documentReminderDays: z.array(z.number().int()).default([60, 30, 15, 7, 1]),
  evidenceRetentionDays: z.number().int().min(1).max(90).default(7),
  /** On-prem only: address of an 80 mm ESC/POS printer on the restaurant network. */
  printerHost: z.string().trim().regex(/^([\w.-]+(:\d{1,5})?)?$/, 'Use an address like 192.168.1.50').default(''),
  attendanceLanOnly: z.boolean().default(false),
  /** A working day runs from this time to the same time next morning, so work after midnight counts for the evening it belongs to. */
  dayStartMin: z.number().int().min(0).max(600).default(240),
  openMin: z.number().int().min(0).max(1440).default(660),
  closeMin: z.number().int().min(0).max(1440).default(1380),
  mealPeriods: z.array(z.object({ key: z.string(), startMin: z.number(), endMin: z.number() })).default([
    { key: 'breakfast', startMin: 420, endMin: 690 },
    { key: 'lunch', startMin: 690, endMin: 1020 },
    { key: 'dinner', startMin: 1020, endMin: 1440 },
  ]),
  payroll: z.object({
    overtimeMultiplier: z.number().min(1).max(3).default(1),
    pf: z.object({ enabled: z.boolean(), bp: z.number() }).default({ enabled: false, bp: 1200 }),
    esi: z.object({ enabled: z.boolean(), bp: z.number() }).default({ enabled: false, bp: 75 }),
    pt: z.object({ enabled: z.boolean(), paise: z.number() }).default({ enabled: false, paise: 20_000 }),
  }).prefault({}),
});
export type Settings = z.infer<typeof settingsSchema>;
export const parseSettings = (raw: unknown): Settings => settingsSchema.parse(raw ?? {});

/** Administrative feature flags (PLT-08). They switch modules on or off; they are not plans or paywalls. */
export const featureSchema = z.object({
  qrOrdering: z.boolean().default(true),
  inventory: z.boolean().default(true),
  staff: z.boolean().default(true),
  compliance: z.boolean().default(true),
  cameras: z.boolean().default(true),
  ai: z.boolean().default(true),
  marketing: z.boolean().default(true),
});
export type Features = z.infer<typeof featureSchema>;
export const parseFeatures = (raw: unknown): Features => featureSchema.parse(raw ?? {});
