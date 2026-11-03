/**
 * Sentence-case labels and status tones for the accident management
 * vocabulary (spec 2026-10-23 §3). STATUS_LABELS lives in ./vocabulary.ts.
 */
import type { SemanticTone } from '@/components/ui/statusTones';
import {
  CLAIM_OUTCOMES, CLAIM_STATUSES, CLAIMING, COST_CLAIM_TYPES, COST_PAYERS, COST_TYPES, COVERAGES, SEVERITIES,
  type AccidentStatus, type AttachmentKind,
} from './vocabulary';

type Labels<T extends readonly string[]> = Record<T[number], string>;

export const SEVERITY_LABELS: Labels<typeof SEVERITIES> = { MINOR: 'Minor', MAJOR: 'Major' };
export const COVERAGE_LABELS: Labels<typeof COVERAGES> = { COMPREHENSIVE: 'Comprehensive', TPFT: 'Third party, fire & theft', TP: 'Third party only' };
export const CLAIMING_LABELS: Labels<typeof CLAIMING> = { OWN: 'Own insurer', THIRD_PARTY: 'Third party', RECORD_ONLY: 'Record only' };
export const CLAIM_STATUS_LABELS: Labels<typeof CLAIM_STATUSES> = {
  NOT_FILED: 'Not filed', SUBMITTED: 'Submitted', SURVEYED: 'Surveyed', APPROVED: 'Approved',
  DISPUTED: 'Disputed', REJECTED: 'Rejected', SETTLED: 'Settled',
};
export const CLAIM_OUTCOME_LABELS: Labels<typeof CLAIM_OUTCOMES> = { OD: 'Own damage', TP: 'Third party', SPLIT: 'Split liability', NONE: 'No claim' };
export const COST_TYPE_LABELS: Labels<typeof COST_TYPES> = {
  REPAIR: 'Repair', TOWING: 'Towing', WINDSCREEN: 'Windscreen', EXCESS: 'Excess', CASH: 'Cash',
  PRIVATE_SETTLEMENT: 'Private settlement', OTHER: 'Other',
};
export const COST_CLAIM_TYPE_LABELS: Labels<typeof COST_CLAIM_TYPES> = {
  OD: 'Own damage', TP: 'Third party', CASH: 'Cash', PRIVATE: 'Private', WINDSCREEN: 'Windscreen',
};
export const PAYER_LABELS: Labels<typeof COST_PAYERS> = { INSURER: 'Insurer', CUSTOMER: 'Customer', GOLDBELL: 'Goldbell', THIRD_PARTY: 'Third party' };
export const ATTACHMENT_LABELS: Record<AttachmentKind, string> = {
  PHOTO: 'Damage photos', IC_DL: 'IC / driving licence', COMPANY_STAMP: 'Company stamp', INSURANCE_CERT: 'Insurance certificate',
  POLICE_REPORT: 'Police report', VIDEO_LINK: 'Video link', OTHER: 'Other',
};

export const STATUS_TONES: Record<AccidentStatus, SemanticTone> = {
  REPORTED: 'warning', TOWED: 'danger', IN_WORKSHOP: 'info', UNDER_REPAIR: 'info', QC: 'info', CLOSED: 'success',
};

export function claimStatusTone(status: string | null | undefined): SemanticTone {
  if (status === 'SETTLED' || status === 'APPROVED') return 'success';
  if (status === 'DISPUTED' || status === 'REJECTED') return 'danger';
  if (status === 'SUBMITTED' || status === 'SURVEYED') return 'info';
  return 'neutral';
}

/** `{value,label}` options for a select over one vocabulary. */
export function optionsOf<T extends string>(labels: Record<T, string>): Array<{ value: T; label: string }> {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}
