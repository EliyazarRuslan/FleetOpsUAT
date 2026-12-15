/**
 * One field set for the Command Center Add job and Edit job forms. Both
 * render the same sections in the same order; `mode` only hides fields the
 * edit save (PATCH /api/detailing from EditJobModal) does not accept.
 */
import type { RequiredCheck } from '@/components/ui/form/missingFields';

export type JobFormMode = 'create' | 'edit';

/** Fields EditJobModal saves. Everything else is create-only: workshop and
 *  job scope stay in the inline paired editor (Send to workshop mirrors
 *  them), Job PIC is changed on the job row, the Yes/No decision too. */
export const EDITABLE_JOB_FIELDS = [
  'vehicleNumber', 'vehicleModel', 'agreementNo', 'vehReplRemarks', 'replacementVehicleModel', 'backToBack', 'rplVehLocation',
  'company', 'username', 'contactNumber', 'address', 'userEmail',
  'jobDate', 'timeSlot',
  'jobTime', 'detailId',
  'pickUpBy', 'retBy', 'remarks',
] as const;

export type EditableJobField = (typeof EDITABLE_JOB_FIELDS)[number];

const EDITABLE = new Set<string>(EDITABLE_JOB_FIELDS);

/** Whether a field key renders in this mode. */
export function jobFieldVisible(mode: JobFormMode, key: string): boolean {
  return mode === 'create' || EDITABLE.has(key);
}

export const REPLACEMENT_DETAIL_KEYS = ['vehReplRemarks', 'replacementVehicleModel', 'backToBack', 'rplVehLocation'] as const;

/**
 * Replacement fields follow the Yes/No decision. Add: only after "Yes".
 * Edit (decision is changed on the job row, not here): hidden only when the
 * job said "No" and none of the fields hold a value, so nothing is lost.
 */
export function showReplacementDetails(mode: JobFormMode, form: Record<string, string | undefined>): boolean {
  if (mode === 'create') return form.replacementDecision === 'NEEDED';
  if (form.replacementDecision !== 'NONE') return true;
  return REPLACEMENT_DETAIL_KEYS.some((k) => Boolean(form[k]?.trim()));
}

/** Required checks for Add job, in form order (feeds the "Missing: …" hint). */
export function createJobChecks(form: Record<string, string | undefined>, hasScope: boolean): RequiredCheck[] {
  return [
    { label: 'Vehicle plate', value: form.vehicleNumber },
    { label: 'Replacement vehicle', ok: form.replacementDecision === 'NEEDED' || form.replacementDecision === 'NONE' },
    { label: 'Date', value: form.date },
    { label: 'Time slot', value: form.timeSlot },
    { label: 'Workshop and job scope', ok: hasScope },
  ];
}

/** Required checks for Edit job (form order). */
export function editJobChecks(form: Record<string, string | undefined>): RequiredCheck[] {
  return [
    { label: 'Vehicle plate', value: form.vehicleNumber },
    { label: 'Date', value: form.jobDate },
    { label: 'Time slot', value: form.timeSlot },
  ];
}
