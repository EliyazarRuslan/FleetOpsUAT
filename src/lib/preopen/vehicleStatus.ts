/**
 * Availability-register suggestion for a pre-open check (spec 2026-11-02 §5–§6).
 * Pure. "Pending QC" already exists in the availability vocabulary
 * (src/lib/availabilityStatus.ts); the CCE confirms the suggestion, which goes
 * through patchVehicleAvailability only (never changeVehicleStatus).
 */
import type { CheckStatus } from './types';

export const PREOPEN_STATUS_CHOICES = ['Pending QC', 'Available'] as const;
export type PreopenStatusChoice = (typeof PREOPEN_STATUS_CHOICES)[number];

const SUGGESTION: Readonly<Record<CheckStatus, PreopenStatusChoice | null>> = {
  SUBMITTED: 'Pending QC',
  IN_PREP: 'Pending QC',
  READY_FOR_QC: 'Pending QC',
  QC_FAILED: 'Pending QC',
  QC_PASSED: 'Available',
  CONSUMED: null,
  LAPSED: null,
};

/** Pending QC while the check is live, Available once it passed, nothing after it is used or lapsed. */
export function suggestedPreopenStatus(status: CheckStatus): PreopenStatusChoice | null {
  return SUGGESTION[status] ?? null;
}
