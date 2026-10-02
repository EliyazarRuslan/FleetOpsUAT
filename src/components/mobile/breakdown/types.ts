/**
 * Shared state shape for the mobile-web Breakdown / Accident report form.
 *
 * Mirrors the native Android `BreakdownFormState`
 * (mobile/.../ui/form/BreakdownFormViewModel.kt) field-for-field. Dates/times
 * are kept as plain strings (the values yielded by `<input type="date|time">`)
 * and serialised to the wire shape on submit, exactly like the native form
 * formats `LocalDate`/`LocalTime` to ISO on submit.
 */

import { OVERTIME_PAIR_MESSAGE, overtimePairIncomplete } from '@/lib/overtime';
import { isBlank, isRequired, type FormRules } from '@/lib/formRules/catalog';

export const BREAKDOWN_FORM_KEY = 'mobile-breakdown-report' as const;

export interface BreakdownFormState {
  // ── Breakdown / Accident ──────────────────────────────────────────────
  activationDate: string; // yyyy-MM-dd ("" = unset)
  activationTime: string; // HH:mm ("" = unset)
  callTakenBy: string;
  jobType: string; // BREAKDOWN | ACCIDENT
  vehicleNumber: string;
  model: string;
  company: string;
  callerName: string;
  callerPhone: string;
  location: string;
  breakdownDetails: string;
  /** What the SRT did on site — required by default (Settings → Required Fields). */
  actionTaken: string;
  remarks: string;
  replacementNeeded: boolean | null;
  /** Plate of the chosen replacement vehicle; "" until the CCE/runner picks one. */
  replacementVehicle: string;

  // ── Workshop Information ──────────────────────────────────────────────
  workshop: string;
  accidentTo: string;
  towingVendor: string;
  towPhone: string;

  // ── Overtime ──────────────────────────────────────────────────────────
  // All optional ("" = no overtime claimed). Both times or neither; the hour
  // count is derived from the pair, never held in state.
  overtimeStart: string; // HH:mm ("" = unset)
  overtimeEnd: string; // HH:mm ("" = unset)
  overtimeReason: string;

  // ── Service Info ──────────────────────────────────────────────────────
  regDate: string; // yyyy-MM-dd ("" = unset)
  keyPressRemoteOnly: boolean;
  keyPressManualOnly: boolean;
  cceCustomer: boolean;
  dfsFmp: boolean;
  nextServicingMileage: string; // digits only ("" = unset)
  obuInstallBy: string;
  obuNumber: string;
  vep: boolean;
  noReplClause: boolean;
}

/** Per-field validation messages. */
export type ValidationErrors = Partial<Record<keyof BreakdownFormState, string>>;

/** Catalog-configurable fields, in form order (Settings → Required Fields decides). */
const RULE_FIELDS: readonly (keyof BreakdownFormState)[] = [
  'callTakenBy', 'jobType', 'model', 'company', 'location', 'breakdownDetails', 'actionTaken', 'remarks',
  'replacementNeeded', 'workshop', 'towingVendor',
];

export const INITIAL_BREAKDOWN_STATE: BreakdownFormState = {
  activationDate: '',
  activationTime: '',
  callTakenBy: '',
  jobType: 'BREAKDOWN',
  vehicleNumber: '',
  model: '',
  company: '',
  callerName: '',
  callerPhone: '',
  location: '',
  breakdownDetails: '',
  actionTaken: '',
  remarks: '',
  replacementNeeded: null,
  replacementVehicle: '',
  workshop: '',
  accidentTo: '',
  towingVendor: '',
  towPhone: '',
  overtimeStart: '',
  overtimeEnd: '',
  overtimeReason: '',
  regDate: '',
  keyPressRemoteOnly: false,
  keyPressManualOnly: false,
  cceCustomer: false,
  dfsFmp: false,
  nextServicingMileage: '',
  obuInstallBy: '',
  obuNumber: '',
  vep: false,
  noReplClause: false,
};

/**
 * Coerce an untrusted prefill payload (fc_breakdown_prefills JSON, entered by
 * the CCE on the desktop Recoveries page) into a Partial<BreakdownFormState>.
 * Only known keys with the exact expected type survive; blank strings are
 * dropped so they never clobber a better fallback.
 */
export function sanitizePrefill(raw: Record<string, unknown> | null | undefined): Partial<BreakdownFormState> {
  if (!raw) return {};
  const out: Partial<BreakdownFormState> = {};
  for (const key of Object.keys(INITIAL_BREAKDOWN_STATE) as (keyof BreakdownFormState)[]) {
    const value = raw[key];
    if (key === 'replacementNeeded') {
      if (typeof value === 'boolean' || value === null) out.replacementNeeded = value as boolean | null;
      continue;
    }
    const initial = INITIAL_BREAKDOWN_STATE[key];
    if (typeof initial === 'boolean') {
      if (typeof value === 'boolean') (out as Record<string, unknown>)[key] = value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

/** Is this field required right now? Catalog defaults until the rules load. */
export function breakdownFieldRequired(rules: FormRules | undefined, key: keyof BreakdownFormState): boolean {
  return isRequired(rules, BREAKDOWN_FORM_KEY, key, false);
}

/**
 * Validate the required fields. Returns a map of field → message; an empty
 * object means the form may be submitted. Which fields are required comes
 * from the admin rules (Settings → Required Fields); the catalog defaults
 * mirror the native `BreakdownFormViewModel.validate`.
 */
export function validateBreakdown(s: BreakdownFormState, rules?: FormRules): ValidationErrors {
  const errors: ValidationErrors = {};
  // callerName / callerPhone are intentionally NOT validated: they are
  // read-only customer fields prefilled from the assignment card, so an
  // empty prefill must not block submission.
  for (const key of RULE_FIELDS) {
    if (breakdownFieldRequired(rules, key) && isBlank(s[key])) errors[key] = 'Required';
  }
  // Overtime is optional as a block, but half a pair can't be costed.
  if (overtimePairIncomplete(s.overtimeStart, s.overtimeEnd)) {
    errors.overtimeStart = OVERTIME_PAIR_MESSAGE;
  }
  return errors;
}

/**
 * Build the rich 27-field payload the API expects JSON-encoded in `notes`.
 * Keys are EXACT camelCase mirrors of the native `MobileBreakdownReportRequest`
 * DTO so the backend importer parses it without a label-mapping step.
 */
export function toRichNotes(s: BreakdownFormState, assignmentId: string) {
  const trimOrNull = (v: string) => {
    const t = v.trim();
    return t.length > 0 ? t : null;
  };
  const mileage = s.nextServicingMileage.trim();
  return {
    assignmentId,
    activationDate: trimOrNull(s.activationDate),
    activationTime: trimOrNull(s.activationTime),
    callTakenBy: s.callTakenBy.trim(),
    jobType: s.jobType,
    vehicleNo: trimOrNull(s.vehicleNumber),
    model: s.model.trim(),
    company: s.company.trim(),
    callerName: s.callerName.trim(),
    callerHp: s.callerPhone.trim(),
    location: s.location.trim(),
    breakdownDetails: s.breakdownDetails.trim(),
    actionTaken: trimOrNull(s.actionTaken),
    remarks: s.remarks.trim(),
    needReplacementVehicle: s.replacementNeeded === true,
    replacementVehicle: trimOrNull(s.replacementVehicle),
    workshop: trimOrNull(s.workshop),
    accidentTo: trimOrNull(s.accidentTo),
    towingVendor: trimOrNull(s.towingVendor),
    towPhone: trimOrNull(s.towPhone),
    regDate: trimOrNull(s.regDate),
    keyPressRemoteOnly: s.keyPressRemoteOnly,
    keyPressManualKeyOnly: s.keyPressManualOnly,
    cceCustomer: s.cceCustomer,
    dfsFmp: s.dfsFmp,
    vep: s.vep,
    noReplCndTerminationClause: s.noReplClause,
    nextServicingMileage: mileage ? Number.parseInt(mileage, 10) : null,
    obuInstallBy: trimOrNull(s.obuInstallBy),
    obuNumber: trimOrNull(s.obuNumber),
    // Overtime: times + reason only. The route derives the hour count from
    // the pair so its stored value can't drift from the times.
    overtimeStart: trimOrNull(s.overtimeStart),
    overtimeEnd: trimOrNull(s.overtimeEnd),
    overtimeReason: trimOrNull(s.overtimeReason),
  };
}
