import { requiredFieldsHint, type SectionStatus } from '@/components/mobile/kit/sectionState';
import { displayClockTime } from '@/lib/mobile/format';
import { fmtIsoDate } from '@/lib/sgTime';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import { findFieldSpec, missingRequired, type FormRules } from '@/lib/formRules/catalog';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { FieldErrors, FormState, VehicleOutcome } from '../_components/types';

/**
 * Open/closed state, status word and one-line summary for every section of
 * the detailing / Recovery Form. Pure — reads the state the page holds.
 *
 * A section opens when it has an error or a required gap; Notes and Photos
 * (the work the visit is filling in now) open while the form is editable;
 * everything else stays closed behind its summary.
 */

export type DetailingSectionId =
  | 'job'
  | 'vehicle'
  | 'customer'
  | 'schedule'
  | 'claim'
  | 'expenses'
  | 'outcome'
  | 'notes'
  | 'photos';

export const SECTION_ORDER: readonly DetailingSectionId[] = [
  'job', 'vehicle', 'customer', 'schedule', 'claim', 'expenses', 'outcome', 'notes', 'photos',
];

export const SECTION_TITLE: Readonly<Record<DetailingSectionId, string>> = {
  job: 'Job',
  vehicle: 'Vehicle',
  customer: 'Customer',
  schedule: 'Schedule',
  claim: 'Claim and allowance',
  expenses: 'Vehicle expenses',
  outcome: 'Vehicle outcome',
  notes: 'Notes',
  photos: 'Photos',
};

/** DOM id per section — the jump list and Edit buttons target these. */
export const sectionDomId = (id: DetailingSectionId): string => `sec-${id}`;

export interface SectionView {
  status: SectionStatus;
  summary: string | null;
  defaultOpen: boolean;
  statusText?: string | null;
}

/** Which section owns each validated field. */
const FIELD_SECTION: Partial<Record<keyof FormState, DetailingSectionId>> = {
  purposeOfDetail: 'job',
  jobPic: 'job',
  vehicleNumber: 'vehicle',
  vepNumber: 'vehicle',
  replacementVepNumber: 'vehicle',
  company: 'customer',
  timeSlot: 'schedule',
  addressOfDetail: 'schedule',
  numberOfDetail: 'claim',
  detailReason: 'claim',
  overtimeStart: 'claim',
  overtimeEnd: 'claim',
  overtimeReason: 'claim',
  vehicleOutcome: 'outcome',
  workshopName: 'outcome',
  towVendor: 'outcome',
  actionTaken: 'notes',
  remarks: 'notes',
};

export interface RequiredGap {
  section: DetailingSectionId;
  label: string;
}

export interface SectionInput {
  form: FormState;
  fieldErrors: FieldErrors;
  rules: FormRules | undefined;
  /** Action Taken is asked (recovery work); absent = asked. */
  actionTakenShown?: boolean;
  /** Fields read-only (not started / finished / review / viewer). */
  fieldsLocked: boolean;
  photosLocked: boolean;
  /** Start needs a dashboard reading that has not been taken yet. */
  readingNeeded: boolean;
  /** Sign gates on: the current hand-over's voucher stage has nothing recorded yet. */
  stageUnmarked?: boolean;
  currentKm: number | null;
  expenseErrors: readonly (string | null)[];
  outcome: { show: boolean; value: VehicleOutcome; errors: Partial<Record<keyof FormState, string>> };
  workshopPairs: readonly MobileWorkshopPair[];
  photos: { saved: number; onPhone: number };
}

const OUTCOME_TITLE: Record<Exclude<VehicleOutcome, ''>, string> = {
  RETURNED: 'Fixed on site',
  WORKSHOP: 'Sent to workshop',
  OUTSOURCED: 'Outsourced',
};

/** Required fields still blank (admin rules + the outcome), only while editable. */
export function requiredGaps(i: SectionInput): RequiredGap[] {
  if (i.fieldsLocked) return [];
  const values = i.form as unknown as Record<string, unknown>;
  const fromRules = missingRequired(i.rules, 'mobile-detailing-job', values).flatMap((key) => {
    const section = FIELD_SECTION[key as keyof FormState];
    const label = findFieldSpec('mobile-detailing-job', key)?.label ?? key;
    return section ? [{ section, label }] : [];
  });
  const fromOutcome = i.outcome.show
    ? (Object.keys(i.outcome.errors) as (keyof FormState)[]).map((key) => ({
        section: 'outcome' as const,
        label: key === 'vehicleOutcome' ? 'Vehicle outcome' : key === 'workshopName' ? 'Workshop' : 'Vendor',
      }))
    : [];
  return [...fromRules, ...fromOutcome];
}

/** "Fill the 2 required fields in Notes" / "Fill 3 required fields: 2 in Job, 1 in Notes". */
export function requiredHint(gaps: readonly RequiredGap[]): string | null {
  return requiredFieldsHint(
    SECTION_ORDER.map((id) => ({ title: SECTION_TITLE[id], count: gaps.filter((g) => g.section === id).length })),
  );
}

function hasError(id: DetailingSectionId, i: SectionInput): boolean {
  if (id === 'expenses') return i.expenseErrors.some(Boolean);
  return (Object.keys(i.fieldErrors) as (keyof FormState)[]).some(
    (key) => FIELD_SECTION[key] === id && Boolean(i.fieldErrors[key]),
  );
}

const OPTIONAL_SECTIONS: ReadonlySet<DetailingSectionId> = new Set(['claim', 'expenses', 'photos']);

function statusFor(id: DetailingSectionId, i: SectionInput, gaps: readonly RequiredGap[]): SectionStatus {
  if (hasError(id, i)) return 'error';
  if (id === 'vehicle' && (i.readingNeeded || i.stageUnmarked)) return 'needs-input';
  if (id === 'photos' ? i.photosLocked : i.fieldsLocked) return 'locked';
  if (gaps.some((g) => g.section === id)) return 'needs-input';
  return OPTIONAL_SECTIONS.has(id) ? 'optional' : 'complete';
}

const join = (parts: readonly (string | null | undefined | false)[]): string | null =>
  parts.filter(Boolean).join(' · ') || null;

const TIERS = [
  ['claim12', '$12'],
  ['claim25', '$25'],
  ['claim32', '$32'],
  ['claim40', '$40'],
] as const;

/** Date ("29 Nov 2026") · start · slot (when it differs) · address — times shown as HH:MM. */
function scheduleSummary(f: FormState): string | null {
  const start = displayClockTime(f.startTime);
  const slot = displayClockTime(f.timeSlot);
  return join([fmtIsoDate(f.detailDate), start && `Start ${start}`, slot && slot !== start && `Slot ${slot}`, f.addressOfDetail]);
}

function summaryFor(id: DetailingSectionId, i: SectionInput): string | null {
  const f = i.form;
  switch (id) {
    case 'job': {
      const scope = i.workshopPairs.length > 0
        ? i.workshopPairs.map((p) => [p.workshop, p.scope].filter(Boolean).join(' · ')).join('; ')
        : f.purposeOfDetail.filter(Boolean).join(', ');
      return join([scope, f.jobPic && `PIC ${f.jobPic}`]);
    }
    case 'vehicle':
      return join([
        i.currentKm != null ? `${i.currentKm.toLocaleString('en-SG')} km` : 'No reading yet',
        f.vepNumber && `VEP ${f.vepNumber}`,
      ]);
    case 'customer':
      return join([f.company, f.userName]);
    case 'schedule':
      return scheduleSummary(f);
    case 'claim': {
      const tier = TIERS.find(([key]) => f[key])?.[1];
      const n = parseInt(f.numberOfDetail, 10) || 1;
      return join([`${n} detail${n === 1 ? '' : 's'}`, tier && `${tier} tier`, f.overtimeStart && `OT from ${f.overtimeStart}`]);
    }
    case 'expenses':
      return f.expenses.length > 0 ? `${f.expenses.length} expense${f.expenses.length === 1 ? '' : 's'}` : 'None declared';
    case 'outcome':
      return i.outcome.value ? OUTCOME_TITLE[i.outcome.value] : 'Not chosen yet';
    case 'notes':
      if (i.actionTakenShown === false) return f.remarks.trim() || 'No remarks';
      return f.actionTaken.trim() || 'Action Taken not filled';
    case 'photos':
      return i.photos.onPhone > 0 ? `${i.photos.onPhone} ${EVIDENCE_STATUS['on-phone'].label.toLowerCase()}` : null;
  }
}

function photoCountText(p: SectionInput['photos']): string {
  const total = p.saved + p.onPhone;
  return total === 0 ? 'No photos yet' : `${total} photo${total === 1 ? '' : 's'}`;
}

export function deriveDetailingSections(i: SectionInput): Record<DetailingSectionId, SectionView> {
  const gaps = requiredGaps(i);
  const entries = SECTION_ORDER.map((id) => {
    const status = statusFor(id, i, gaps);
    const working = id === 'photos' ? !i.photosLocked : !i.fieldsLocked;
    const view: SectionView = {
      status,
      summary: summaryFor(id, i),
      // The work being filled in now: the notes and the evidence.
      defaultOpen: working && (id === 'notes' || id === 'photos'),
      statusText: id === 'photos' && status !== 'error' ? photoCountText(i.photos) : null,
    };
    return [id, view] as const;
  });
  return Object.fromEntries(entries) as Record<DetailingSectionId, SectionView>;
}
