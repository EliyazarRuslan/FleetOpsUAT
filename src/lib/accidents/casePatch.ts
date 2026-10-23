/**
 * Office edits of an incident case (spec 2026-10-23 §5): summary, typed
 * timeline, insurance & claim and repair fields. The drawer sends strings
 * ('' clears a field); each key maps to one fc_accident_cases column through
 * this table only, so a column name never comes from the request.
 *
 * Status is not here — it moves through the server-enforced pipeline
 * (accidents:set-status). `cleared_at` is stamped by that pipeline too. These
 * edits need accidents:edit-case.
 */
import { z } from 'zod';
import { CLAIM_OUTCOMES, CLAIM_STATUSES, CLAIMING, COVERAGES, SEVERITIES } from './vocabulary';

export type CaseFieldKind = 'text' | 'enum' | 'datetime' | 'date';

export interface CaseFieldDef {
  column: string;
  kind: CaseFieldKind;
  max?: number;
  values?: readonly string[];
  label: string;
}

export const CASE_FIELDS = {
  severity: { column: 'severity', kind: 'enum', values: SEVERITIES, label: 'Severity' },
  description: { column: 'description', kind: 'text', max: 2000, label: 'Description' },
  rentalAgreementNo: { column: 'rental_agreement_no', kind: 'text', max: 50, label: 'Rental agreement no.' },
  driverName: { column: 'driver_name', kind: 'text', max: 200, label: 'Driver' },
  accidentAt: { column: 'accident_at', kind: 'datetime', label: 'Accident' },
  notifiedAt: { column: 'notified_at', kind: 'datetime', label: 'Notified' },
  reportFiledAt: { column: 'report_filed_at', kind: 'datetime', label: 'Statement filed' },
  claimSubmittedAt: { column: 'claim_submitted_at', kind: 'datetime', label: 'Claim submitted' },
  surveyorAt: { column: 'surveyor_at', kind: 'datetime', label: 'Surveyor' },
  repairApprovedAt: { column: 'repair_approved_at', kind: 'datetime', label: 'Repair approved' },
  vehicleReturnedAt: { column: 'vehicle_returned_at', kind: 'datetime', label: 'Vehicle returned' },
  insurer: { column: 'insurer', kind: 'text', max: 200, label: 'Insurer' },
  policyNo: { column: 'policy_no', kind: 'text', max: 100, label: 'Policy no.' },
  coverage: { column: 'coverage', kind: 'enum', values: COVERAGES, label: 'Coverage' },
  claiming: { column: 'claiming', kind: 'enum', values: CLAIMING, label: 'Claiming' },
  claimStatus: { column: 'claim_status', kind: 'enum', values: CLAIM_STATUSES, label: 'Claim status' },
  claimOutcome: { column: 'claim_outcome', kind: 'enum', values: CLAIM_OUTCOMES, label: 'Claim outcome' },
  disputeReason: { column: 'dispute_reason', kind: 'text', max: 1000, label: 'Dispute / rejection reason' },
  workshop: { column: 'workshop', kind: 'text', max: 255, label: 'Workshop' },
  workshopJobId: { column: 'workshop_job_id', kind: 'text', max: 100, label: 'Workshop job' },
  estReadyDate: { column: 'est_ready_date', kind: 'date', label: 'Est. ready' },
  dateInWs: { column: 'date_in_workshop', kind: 'date', label: 'Date in workshop' },
  dateReturn: { column: 'date_return', kind: 'date', label: 'Date out' },
} as const satisfies Record<string, CaseFieldDef>;

export type CaseFieldKey = keyof typeof CASE_FIELDS;
export const CASE_FIELD_KEYS = Object.keys(CASE_FIELDS) as CaseFieldKey[];

/** Typed timeline keys in pipeline order (cleared_at is the status pipeline's). */
export const TIMELINE_KEYS = [
  'accidentAt', 'notifiedAt', 'reportFiledAt', 'claimSubmittedAt', 'surveyorAt', 'repairApprovedAt', 'vehicleReturnedAt',
] as const satisfies readonly CaseFieldKey[];

/** SGT wall time from a datetime-local picker, or a full ISO instant. */
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fieldSchema(def: CaseFieldDef): z.ZodType<string | null> {
  const blank = z.literal('').transform(() => null);
  if (def.kind === 'enum') return z.union([blank, z.enum(def.values as [string, ...string[]])]);
  if (def.kind === 'datetime') return z.union([blank, z.string().regex(DATETIME, `${def.label}: pick a date and time`)]);
  if (def.kind === 'date') return z.union([blank, z.string().regex(DATE, `${def.label}: use yyyy-mm-dd`)]);
  return z.string().trim().max(def.max ?? 200, `${def.label} is too long`).transform((v) => v || null);
}

const shape = Object.fromEntries(
  CASE_FIELD_KEYS.map((k) => [k, fieldSchema(CASE_FIELDS[k]).optional()]),
) as Record<CaseFieldKey, z.ZodOptional<z.ZodType<string | null>>>;

export const casePatchSchema = z.strictObject(shape)
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'Nothing to change');
export type CasePatch = z.infer<typeof casePatchSchema>;

/** A datetime-local value is Singapore wall time; a value with an offset is taken as given. */
export function datetimeValue(value: string): Date {
  return new Date(/[Zz]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value.length === 16 ? `${value}:00` : value}+08:00`);
}

export interface PatchEntry {
  key: CaseFieldKey;
  def: CaseFieldDef;
  value: string | null;
}

/** The changed fields, in table order (so SQL and the audit trail read the same way). */
export function patchEntries(patch: CasePatch): PatchEntry[] {
  return CASE_FIELD_KEYS.flatMap((key) => {
    const value = patch[key];
    return value === undefined ? [] : [{ key, def: CASE_FIELDS[key], value }];
  });
}
