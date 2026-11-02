// Request bodies of /api/damage-assessments (spec 2026-10-26 §7, §10).
// Client-safe so the drawer (M3b) validates with the same rules.
import { z } from 'zod';
import { isValidRate } from './rateCard';
import { OUTCOME_NOTE_REQUIRED, OUTCOMES, VEHICLE_STATUS_CHOICES } from './settlement';
import { PRICE_TABLES } from './types';

/** SQL Server ROWVERSION as CONVERT(VARCHAR(18), row_version, 1) prints it. */
export const ROW_VERSION = /^0x[0-9A-Fa-f]{16}$/;
export const rowVersionSchema = z.string().regex(ROW_VERSION, 'Reload the assessment and try again');

const money = z.number().refine(isValidRate, 'Amounts are 0–100,000 with at most 2 decimals');
const reason = z.string().trim().max(500, 'Reason too long');
const lineKey = z.string().min(1).max(400);
const markId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Invalid mark');
const panelId = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Invalid panel');

export const openAssessmentSchema = z.strictObject({ conditionId: z.uuid() });

export const saveAssessmentSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  priceTable: z.enum(PRICE_TABLES),
  mileageAllowanceKm: z.number().int().min(0).max(1_000_000).nullable(),
  panelBeatingPanelIds: z.array(panelId).max(40).default([]),
  panelOverrides: z.record(markId, panelId).default({})
    .refine((o) => Object.keys(o).length <= 200, 'Too many panel overrides'),
  lineEdits: z.array(z.strictObject({ lineKey, amount: money.nullable(), reason: reason.optional() })).max(100).default([]),
  manualLines: z.array(z.strictObject({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Invalid line'),
    label: z.string().trim().min(1, 'Describe the charge').max(200, 'Description too long'),
    amount: money,
    reason: reason.min(1, 'Give a reason'),
  })).max(30).default([])
    .refine((lines) => new Set(lines.map((l) => l.id)).size === lines.length, 'Duplicate manual line'),
  removedLines: z.array(z.strictObject({ lineKey, reason: reason.min(1, 'Give a reason') })).max(100).default([]),
  /** Logo sticker removal: panels 0–99 (bands 1–6 priced; more is "price needed"); null = none. */
  stickerPanels: z.number().int('Whole panels').min(0).max(99).nullable().default(null),
  /** Customer code set by hand when the agreement has none (checked against the customer master). */
  customerCode: z.string().trim().regex(/^[A-Za-z0-9 _./&-]{1,50}$/, 'Invalid customer code').optional(),
});
export type SaveAssessmentInput = z.infer<typeof saveAssessmentSchema>;

export const versionOnlySchema = z.strictObject({ rowVersion: rowVersionSchema });

export const sendBackSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  note: z.string().trim().min(1, 'Tell the CCE what to change').max(1000, 'Note too long'),
});

export const ASSESSMENT_LIST_FILTERS = ['to-assess', 'needs-manager', 'open', 'all'] as const;
export type AssessmentListFilter = (typeof ASSESSMENT_LIST_FILTERS)[number];

export const listQuerySchema = z.strictObject({
  filter: z.enum(ASSESSMENT_LIST_FILTERS).default('to-assess'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

// ---------------------------------------------------------------- M4 settle

const email = z.email('Enter a valid email').max(254);

export const sendSettlementSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  to: z.array(email).min(1, 'Add at least one recipient').max(5, 'Up to 5 recipients'),
  cc: z.array(email).max(5, 'Up to 5 cc').default([]),
  message: z.string().trim().max(2000, 'Message too long').optional(),
});
export type SendSettlementInput = z.infer<typeof sendSettlementSchema>;

export const outcomeSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  outcome: z.enum(OUTCOMES),
  note: z.string().trim().max(1000, 'Note too long').default(''),
}).refine((b) => !OUTCOME_NOTE_REQUIRED.has(b.outcome) || b.note.length > 0, {
  path: ['note'], message: 'Give a note for a disputed or waived settlement',
});
export type OutcomeInput = z.infer<typeof outcomeSchema>;

export const vehicleStatusSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  status: z.enum(VEHICLE_STATUS_CHOICES),
});
export type VehicleStatusInput = z.infer<typeof vehicleStatusSchema>;

export const workshopStartSchema = z.strictObject({
  rowVersion: rowVersionSchema,
  workshopName: z.string().trim().min(1, 'Name the workshop').max(255, 'Workshop name too long'),
  vendorId: z.string().trim().min(1).max(100).optional(),
});
export type WorkshopStartInput = z.infer<typeof workshopStartSchema>;
