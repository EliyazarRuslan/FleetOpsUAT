import type { OutsourceType, VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import type { VehicleOutcome } from '../_components/types';

export const VEHICLE_OUTCOME_MESSAGE = "Choose where the customer's vehicle is now.";
export const WORKSHOP_NAME_MESSAGE = 'Enter the workshop the vehicle was sent to.';
export const TOW_VENDOR_MESSAGE = 'Enter the vendor the recovery was outsourced to.';
export const OUTSOURCE_TYPE_MESSAGE = 'Pick what was outsourced: Tyre, Battery or Towing.';

/**
 * The outcome the Recovery Form shows and submits. An explicit pick wins;
 * otherwise a job with a replacement out defaults to WORKSHOP (the usual
 * swap-and-tow case) and a job without one stays unanswered. A locked
 * (filed) visit mirrors the job's status instead — the pick itself is not
 * stored on the report.
 */
export function effectiveVehicleOutcome(i: {
  picked: VehicleOutcome;
  hasReplacement: boolean;
  locked: boolean;
  jobStatus: string | null;
}): VehicleOutcome {
  if (i.locked) {
    if (i.picked) return i.picked;
    if (i.jobStatus === 'COMPLETED') return 'RETURNED';
    if (i.jobStatus === 'WORKSHOP' || i.jobStatus === 'READY_RETURN') return 'WORKSHOP';
    return '';
  }
  if (i.picked) return i.picked;
  return i.hasReplacement ? 'WORKSHOP' : '';
}

export interface VehicleOutcomeState {
  /** What the section shows ('' = unanswered). */
  value: VehicleOutcome;
  /** Section renders at all — Recovery Form visits only. */
  show: boolean;
  /** What Submit sends; undefined on detailing visits or when unanswered. */
  payload: Exclude<VehicleOutcome, ''> | undefined;
  /** Submit parks the job at Workshop — leave the page like a completion. */
  parkedAtWorkshop: boolean;
  /** Validation message when a Recovery Form submit has no answer. */
  missingError: string | undefined;
  /** Field errors for the form's map — outcome unanswered, workshop or vendor missing. */
  errors: { vehicleOutcome?: string; workshopName?: string; towVendor?: string; outsourceType?: string };
  /** Workshop shown in the input: the SRT's entry, else the CCE's planned
   *  workshop on this CCR's pair (editable pre-fill). */
  workshopName: string;
  /** Workshop input renders — "Sent to workshop" is the current value. */
  askWorkshop: boolean;
  /** What Submit sends as the workshop; undefined unless sent to a workshop. */
  workshopPayload: string | undefined;
  /** Vendor input renders — "Outsourced" is the current value. */
  askVendor: boolean;
  /** What Submit sends as the vendor; undefined unless outsourced. */
  vendorPayload: string | undefined;
  /** Tyre / Battery / Towing choice renders — "Outsourced" is the current value. */
  askOutsourceType: boolean;
  /** What Submit sends as the outsourced type; undefined unless outsourced and picked. */
  outsourceTypePayload: OutsourceType | undefined;
}

/** The CCE's planned workshop for this CCR's visit — first own pair, else first pair. */
function plannedWorkshop(pairs: readonly { workshop: string; mine: boolean }[]): string {
  const own = pairs.find((p) => p.mine) ?? pairs[0];
  return (own?.workshop ?? '').trim();
}

/** Everything the form page needs from the outcome, derived once per render. */
export function deriveVehicleOutcome(i: {
  picked: VehicleOutcome;
  replacementVehicle: string;
  replacementDecision: string | null;
  locked: boolean;
  jobStatus: string | null;
  isRecoveryVisit: boolean;
  workshopName: string;
  pairs: readonly { workshop: string; mine: boolean }[];
  towVendor: string;
  outsourceType: '' | OutsourceType;
}): VehicleOutcomeState {
  const value = effectiveVehicleOutcome({
    picked: i.picked,
    hasReplacement: i.replacementVehicle !== '' && i.replacementDecision !== 'NONE',
    locked: i.locked,
    jobStatus: i.jobStatus,
  });
  const answered = i.isRecoveryVisit && value !== '';
  const missingError = i.isRecoveryVisit && value === '' ? VEHICLE_OUTCOME_MESSAGE : undefined;
  const parkedAtWorkshop = answered && value === 'WORKSHOP';
  const workshopName = i.workshopName.trim() || plannedWorkshop(i.pairs);
  const workshopError = parkedAtWorkshop && workshopName === '' ? WORKSHOP_NAME_MESSAGE : undefined;
  const outsourced = answered && value === 'OUTSOURCED';
  const towVendor = i.towVendor.trim();
  const vendorError = outsourced && towVendor === '' ? TOW_VENDOR_MESSAGE : undefined;
  const typeError = outsourced && i.outsourceType === '' ? OUTSOURCE_TYPE_MESSAGE : undefined;
  return {
    value,
    show: i.isRecoveryVisit,
    payload: answered ? (value as Exclude<VehicleOutcome, ''>) : undefined,
    parkedAtWorkshop,
    missingError,
    errors: {
      ...(missingError ? { vehicleOutcome: missingError } : {}),
      ...(workshopError ? { workshopName: workshopError } : {}),
      ...(vendorError ? { towVendor: vendorError } : {}),
      ...(typeError ? { outsourceType: typeError } : {}),
    },
    workshopName,
    askWorkshop: parkedAtWorkshop,
    workshopPayload: parkedAtWorkshop && workshopName ? workshopName : undefined,
    askVendor: outsourced,
    vendorPayload: outsourced && towVendor ? towVendor : undefined,
    askOutsourceType: outsourced,
    outsourceTypePayload: outsourced && i.outsourceType ? i.outsourceType : undefined,
  };
}

/**
 * After a sent submit: stay on the page (scope-only completion banner) only
 * when the job stays open for OTHER CCRs — a Workshop park is this CCR's
 * finish, so it leaves like a completion.
 */
export function staysOnPageAfterSubmit(
  res: { jobCompleted?: boolean } | undefined,
  outcome: Pick<VehicleOutcomeState, 'parkedAtWorkshop'>,
): boolean {
  return res?.jobCompleted === false && !outcome.parkedAtWorkshop;
}

/**
 * The SRT's own outcome pick on the form — never the value guessed from a
 * filed job's status — with the outsourced type and vendor; null when nothing
 * is picked. Decides which recovery form the job opens.
 */
export function pickedOutcomeOf(form: {
  vehicleOutcome: VehicleOutcome;
  outsourceType: '' | OutsourceType;
  towVendor: string;
}): { code: VehicleOutcomeCode; outsourceType: OutsourceType | null; vendor: string | null } | null {
  if (!form.vehicleOutcome) return null;
  return { code: form.vehicleOutcome, outsourceType: form.outsourceType || null, vendor: form.towVendor.trim() || null };
}
