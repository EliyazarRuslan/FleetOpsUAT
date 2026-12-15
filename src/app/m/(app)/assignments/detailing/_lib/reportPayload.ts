import type { FormState, VehicleExpenseRow } from '../_components/types';
import type { VehicleOutcomeState } from './vehicleOutcome';
import { buildExpensePayload } from './buildExpensePayload';
import type { ChecklistCategory } from '@/lib/detailingChecklist';

/**
 * Request bodies for the detailing form's Save (`/assignments/[id]/save`)
 * and Submit (`/detailing-reports`). Moved verbatim out of the page so the
 * exact wire shape is pinned by tests; the page only gathers the inputs.
 */

type ChecklistUploads = Partial<Record<ChecklistCategory, string[]>>;

/** Multi-select job types as a de-duplicated CSV ("Servicing,Other") —
 *  backward compatible with single-value rows. */
export function purposeOfDetailCsv(purposeOfDetail: readonly string[]): string {
  return Array.from(
    new Set(
      purposeOfDetail.flatMap((v) => {
        const t = v.trim();
        return t ? [t] : [];
      }),
    ),
  ).join(',');
}

/** The full form as a draft — linkage ids excluded (they must come from the
 *  card), expense rows serialized as JSON (the draft schema only allows
 *  primitives; hydrateDraft parses it back). */
export function draftFields(form: FormState, expenseRows: readonly VehicleExpenseRow[]): Record<string, unknown> {
  const draft: Record<string, unknown> = { ...form };
  delete draft.detailingJobId;
  delete draft.dispatchId;
  delete draft.agreementNo;
  delete draft.agreementStatus;
  delete draft.expenses;
  draft.expensesJson = JSON.stringify(expenseRows);
  return draft;
}

export interface SavePayloadInput {
  form: FormState;
  expenseRows: readonly VehicleExpenseRow[];
  photoUrls: readonly string[];
  checklistUploaded: ChecklistUploads;
  /** Current Mileage typed on the recovery lane (null = not typed / other lanes). */
  currentMileage?: number | null;
}

/** Mid-job Save: planner-visible job columns + the full draft. */
export function buildSavePayload({ form, expenseRows, photoUrls, checklistUploaded, currentMileage }: SavePayloadInput) {
  const hasChecklist = Object.keys(checklistUploaded).length > 0;
  return {
    remarks: form.remarks,
    actionTaken: form.actionTaken,
    purposeOfDetail: purposeOfDetailCsv(form.purposeOfDetail),
    detailNo: form.detailNo,
    vehicleNumber: form.vehicleNumber,
    vehicleModel: form.vehicleModel,
    addressOfDetail: form.addressOfDetail,
    jobPic: form.jobPic,
    replacementVehicle: form.replacementVehicle,
    replacementVehicleModel: form.replacementVehicleModel,
    startTime: form.startTime,
    timeSlot: form.timeSlot,
    company: form.company,
    ...(currentMileage != null ? { currentMileage } : {}),
    draft: draftFields(form, expenseRows),
    ...(photoUrls.length > 0 ? { photoUrls: [...photoUrls] } : {}),
    ...(hasChecklist ? { checklistPhotos: checklistUploaded } : {}),
  };
}

export interface ReportPayloadInput {
  form: FormState;
  clientReportId: string;
  visitSeq: number | null;
  replacementDecision: string | null;
  expenseRows: readonly VehicleExpenseRow[];
  claim: { majorJobClaim?: string; totalTripAllowance?: number };
  autoOvertimeEnd: string | undefined;
  outcome: Pick<VehicleOutcomeState, 'payload' | 'workshopPayload' | 'vendorPayload' | 'outsourceTypePayload'>;
  photoUrls: readonly string[];
  checklistUploaded: ChecklistUploads;
  /** Current Mileage typed on the recovery lane (null = not typed / other lanes). */
  currentMileage?: number | null;
  /** The replacement stays with the customer — declared at the Submit press (sign gates). */
  replacementStaysOut?: boolean;
}

/** Vehicle + replacement fields of the report (replacement VEP dropped when none). */
function vehicleFields(form: FormState, noReplacement: boolean) {
  return {
    vehicleNumber: form.vehicleNumber || undefined,
    vehicleModel: form.vehicleModel || undefined,
    replacementVehicle: form.replacementVehicle || undefined,
    replacementVehicleModel: form.replacementVehicleModel || undefined,
    fuelType: form.fuelType || undefined,
    vepNumber: form.vepNumber.trim() || undefined,
    replacementVepNumber: noReplacement ? undefined : form.replacementVepNumber.trim() || undefined,
    replacementFuelType: form.replacementFuelType || undefined,
  };
}

/** Submit: the detailing / Recovery Form report body. */
export function buildReportPayload(i: ReportPayloadInput) {
  const { form } = i;
  const noReplacement = i.replacementDecision === 'NONE';
  const vehicleExpenses = buildExpensePayload(i.expenseRows, {
    userVehicle: form.vehicleNumber,
    replacementVehicle: noReplacement ? '' : form.replacementVehicle,
  });
  const purposeOfDetail = purposeOfDetailCsv(form.purposeOfDetail);
  const hasChecklist = Object.keys(i.checklistUploaded).length > 0;
  return {
    clientReportId: i.clientReportId,
    detailingJobId: form.detailingJobId || undefined,
    visitSeq: i.visitSeq ?? undefined,
    dispatchId: form.dispatchId || undefined,
    detailNo: form.detailNo || undefined,
    ...vehicleFields(form, noReplacement),
    addressOfDetail: form.addressOfDetail || undefined,
    purposeOfDetail: purposeOfDetail || undefined,
    jobPic: form.jobPic || undefined,
    detailDate: form.detailDate || undefined,
    startTime: form.startTime || undefined,
    timeSlot: form.timeSlot || undefined,
    reference: form.reference || undefined,
    userName: form.userName || undefined,
    contactNumber: form.contactNumber || undefined,
    company: form.company || undefined,
    currentMileage: i.currentMileage ?? undefined,
    numberOfDetail: parseInt(form.numberOfDetail, 10) || 1,
    detailReason: form.detailReason.trim() || undefined,
    majorJobClaim: i.claim.majorJobClaim,
    totalTripAllowance: i.claim.totalTripAllowance,
    // Overtime: the times and reason only — the server derives the hours
    // from the pair so its stored value can't drift from the times.
    overtimeStart: form.overtimeStart || undefined,
    overtimeEnd: form.overtimeEnd || i.autoOvertimeEnd || undefined,
    overtimeReason: form.overtimeReason.trim() || undefined,
    remarks: form.remarks || undefined,
    actionTaken: form.actionTaken.trim() || undefined,
    vehicleOutcome: i.outcome.payload,
    workshopName: i.outcome.workshopPayload,
    towVendor: i.outcome.vendorPayload,
    outsourceType: i.outcome.outsourceTypePayload,
    photoUrls: i.photoUrls.length > 0 ? [...i.photoUrls] : undefined,
    checklistPhotos: hasChecklist ? i.checklistUploaded : undefined,
    vehicleExpenses: vehicleExpenses.length > 0 ? vehicleExpenses : undefined,
    replacementStaysOut: i.replacementStaysOut ? true : undefined,
    // Sign gates transition marker: this bundle reads a SIGNATURES_MISSING 409,
    // so the server may check signatures (see the detailing-reports route).
    signGates: true,
  };
}
