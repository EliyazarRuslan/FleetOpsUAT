import { requiredFieldsHint, type SectionStatus } from '@/components/mobile/kit/sectionState';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import type { FormRules } from '@/lib/formRules/catalog';
import {
  validateBreakdown,
  type BreakdownFormState,
  type ValidationErrors,
} from '@/components/mobile/breakdown/types';

/**
 * Sections of the SRT breakdown report: the incident first (the immediate
 * task), then workshop, service and overtime disclosed on demand. Pure —
 * the required set is `validateBreakdown`'s own, so the hint can never
 * disagree with what Submit enforces.
 */

export type BreakdownSectionId = 'incident' | 'workshop' | 'service' | 'overtime' | 'photos';

export const BREAKDOWN_SECTION_ORDER: readonly BreakdownSectionId[] = ['incident', 'workshop', 'service', 'overtime', 'photos'];

export const BREAKDOWN_SECTION_TITLE: Readonly<Record<BreakdownSectionId, string>> = {
  incident: 'Breakdown / Accident',
  workshop: 'Workshop Information',
  service: 'Service Info',
  overtime: 'Overtime',
  photos: 'Photos',
};

export const breakdownSectionDomId = (id: BreakdownSectionId): string => `bd-${id}`;

const WORKSHOP_FIELDS = new Set<keyof BreakdownFormState>(['workshop', 'accidentTo', 'towingVendor', 'towPhone']);
const SERVICE_FIELDS = new Set<keyof BreakdownFormState>([
  'regDate', 'keyPressRemoteOnly', 'keyPressManualOnly', 'cceCustomer', 'dfsFmp',
  'nextServicingMileage', 'obuInstallBy', 'obuNumber', 'vep', 'noReplClause',
]);
const OVERTIME_FIELDS = new Set<keyof BreakdownFormState>(['overtimeStart', 'overtimeEnd', 'overtimeReason']);

/** Which section renders a field (everything else is the incident block). */
export function breakdownSectionOf(key: keyof BreakdownFormState): BreakdownSectionId {
  if (WORKSHOP_FIELDS.has(key)) return 'workshop';
  if (SERVICE_FIELDS.has(key)) return 'service';
  if (OVERTIME_FIELDS.has(key)) return 'overtime';
  return 'incident';
}

export interface BreakdownSectionInput {
  state: BreakdownFormState;
  errors: ValidationErrors;
  rules: FormRules | undefined;
  locked: boolean;
  photosPicked: number;
}

export interface BreakdownSectionView {
  status: SectionStatus;
  summary: string | null;
  defaultOpen: boolean;
  statusText?: string | null;
}

const countIn = (keys: readonly string[], id: BreakdownSectionId) =>
  keys.filter((k) => breakdownSectionOf(k as keyof BreakdownFormState) === id).length;

const join = (parts: readonly (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

function summaryFor(id: BreakdownSectionId, s: BreakdownFormState, photos: number): string | null {
  switch (id) {
    case 'incident':
      return join([s.jobType === 'ACCIDENT' ? 'Accident' : 'Breakdown', s.location, s.breakdownDetails]);
    case 'workshop':
      return join([s.workshop, s.towingVendor]) ?? 'Nothing entered';
    case 'service':
      return join([s.regDate && `Reg ${s.regDate}`, s.obuNumber && `OBU ${s.obuNumber}`]) ?? 'Nothing entered';
    case 'overtime':
      return s.overtimeStart || s.overtimeEnd ? `${s.overtimeStart || '—'} to ${s.overtimeEnd || '—'}` : 'No overtime';
    case 'photos':
      return photos > 0 ? `${photos} ${EVIDENCE_STATUS['on-phone'].label.toLowerCase()}` : null;
  }
}

function statusFor(id: BreakdownSectionId, i: BreakdownSectionInput, missing: readonly string[]): SectionStatus {
  if (countIn(Object.keys(i.errors), id) > 0) return 'error';
  if (i.locked) return 'locked';
  if (countIn(missing, id) > 0) return 'needs-input';
  return id === 'incident' ? 'complete' : 'optional';
}

/** Blank required fields right now (validateBreakdown's set), only while editable. */
function missingNow(i: BreakdownSectionInput): string[] {
  return i.locked ? [] : Object.keys(validateBreakdown(i.state, i.rules));
}

export function deriveBreakdownSections(i: BreakdownSectionInput): Record<BreakdownSectionId, BreakdownSectionView> {
  const missing = missingNow(i);
  const entries = BREAKDOWN_SECTION_ORDER.map((id) => [
    id,
    {
      status: statusFor(id, i, missing),
      summary: summaryFor(id, i.state, i.photosPicked),
      // The immediate task stays open while the report is being written.
      defaultOpen: !i.locked && (id === 'incident' || id === 'photos'),
      statusText: id === 'photos' ? (i.photosPicked > 0 ? `${i.photosPicked} photo${i.photosPicked === 1 ? '' : 's'}` : 'No photos yet') : null,
    },
  ] as const);
  return Object.fromEntries(entries) as Record<BreakdownSectionId, BreakdownSectionView>;
}

/** The non-blocking "what's still missing" line beside Submit Report. */
export function breakdownRequiredHint(i: BreakdownSectionInput): string | null {
  const missing = missingNow(i);
  return requiredFieldsHint(
    BREAKDOWN_SECTION_ORDER.map((id) => ({ title: BREAKDOWN_SECTION_TITLE[id], count: countIn(missing, id) })),
  );
}
