import type { ReportExpense } from '@/lib/claims/reportExpenses';
import { OUTSOURCE_TYPES, type OutsourceType } from '@/lib/recoveries/vehicleOutcome';
import type { FormState, VehicleExpenseRow } from '../_components/types';

/**
 * Hydrate job types from the persisted value. Existing rows store a single
 * value ("Servicing"); multi-select rows store a CSV ("Servicing,Other").
 * Always returns at least one entry so the first select row renders.
 */
export function splitJobTypes(raw: string | null | undefined): string[] {
  const parts = (raw ?? '')
    .split(',')
    .flatMap((s) => {
      const t = s.trim();
      return t ? [t] : [];
    });
  return parts.length > 0 ? parts : [''];
}

/**
 * Restore a saved mid-job draft onto the form. Only known FormState keys with
 * the right runtime type are applied — anything else in the stored JSON is
 * ignored. Linkage keys are excluded so a draft can never repoint the form at
 * a different job.
 */
export function hydrateDraft(draft: Record<string, unknown> | null | undefined): Partial<FormState> {
  if (!draft) return {};
  const out: Partial<FormState> = {};
  // Office-owned agreementNo and agreementStatus are never draft values.
  // obuNumber, fuelType + replacementFuelType are deliberately absent — they
  // flow read-only from the fleet master, never from a saved draft.
  const stringKeys: (keyof FormState)[] = [
    'detailNo', 'jobPic', 'reference', 'vehicleNumber', 'vehicleModel',
    'replacementVehicle', 'replacementVehicleModel',
    'vepNumber', 'replacementVepNumber',
    'company', 'userName', 'contactNumber', 'detailDate', 'startTime',
    'timeSlot', 'addressOfDetail', 'numberOfDetail', 'detailReason', 'totalTripAllowance',
    'overtimeStart', 'overtimeEnd', 'overtimeReason',
    'remarks', 'actionTaken', 'workshopName', 'towVendor',
  ];
  for (const key of stringKeys) {
    const v = draft[key];
    if (typeof v === 'string') (out as Record<string, unknown>)[key] = v;
  }
  // Enum-valued — a stale or hand-edited draft must not smuggle in an
  // unknown outcome (the server 400s it).
  if (draft.vehicleOutcome === 'RETURNED' || draft.vehicleOutcome === 'WORKSHOP' || draft.vehicleOutcome === 'OUTSOURCED') {
    out.vehicleOutcome = draft.vehicleOutcome;
  }
  if (typeof draft.outsourceType === 'string' && (OUTSOURCE_TYPES as readonly string[]).includes(draft.outsourceType)) {
    out.outsourceType = draft.outsourceType as OutsourceType;
  }
  const boolKeys: (keyof FormState)[] = ['claim12', 'claim25', 'claim32', 'claim40'];
  for (const key of boolKeys) {
    const v = draft[key];
    if (typeof v === 'boolean') (out as Record<string, unknown>)[key] = v;
  }
  const jobTypes = draft.purposeOfDetail;
  if (Array.isArray(jobTypes) && jobTypes.every((v) => typeof v === 'string')) {
    const cleaned = (jobTypes as string[]).flatMap((s) => {
      const t = s.trim();
      return t ? [t] : [];
    });
    out.purposeOfDetail = cleaned.length > 0 ? cleaned : [''];
  }
  // Vehicle expenses are serialized as a JSON string in the draft (the save
  // schema only allows primitive values). Validate each row's shape.
  if (typeof draft.expensesJson === 'string') {
    try {
      const parsed = JSON.parse(draft.expensesJson);
      if (Array.isArray(parsed)) {
        out.expenses = parsed.flatMap((r): VehicleExpenseRow[] => {
          if (typeof r !== 'object' || r === null) return [];
          const rec = r as Record<string, unknown>;
          const billable = rec.billable === 'YES' || rec.billable === 'NO' ? rec.billable : '';
          const ccrClaim = rec.ccrClaim === 'YES' || rec.ccrClaim === 'NO' ? rec.ccrClaim : '';
          const forVehicle = rec.forVehicle === 'USER' || rec.forVehicle === 'REPLACEMENT' ? rec.forVehicle : '';
          return [{
            type: typeof rec.type === 'string' ? rec.type : '',
            amount: typeof rec.amount === 'string' ? rec.amount : '',
            billable,
            ccrClaim,
            photoUrls: Array.isArray(rec.photoUrls)
              ? (rec.photoUrls as unknown[]).filter((u): u is string => typeof u === 'string')
              : [],
            forVehicle,
          }];
        });
      }
    } catch {
      // Corrupt draft JSON — start with no expense rows.
    }
  }
  return out;
}

/**
 * The vehicle expenses to show on a reopened form: the draft's, else the ones
 * filed on this visit's report. Filing clears the draft's expenses, so a
 * completed job reopened from the Completed list showed none.
 */
export function expensesForForm(
  draftRows: VehicleExpenseRow[] | undefined,
  filed: readonly ReportExpense[] | undefined,
): VehicleExpenseRow[] {
  if (draftRows && draftRows.length > 0) return draftRows;
  return (filed ?? []).map((e) => ({
    type: e.type,
    amount: e.amount.toFixed(2),
    billable: e.billableToCustomer ? 'YES' : 'NO',
    ccrClaim: e.ccrClaim ? 'YES' : 'NO',
    photoUrls: [...e.photoUrls],
    forVehicle: e.forVehicle ?? '',
  }));
}
