/**
 * Shared types + constants for the LTA Inspections surface (Module D).
 *
 * The list/detail/PATCH shapes follow the agent-rental-api contract:
 *   GET  /api/lta-inspections?status=&dueWithinDays=
 *   GET  /api/lta-inspections/[id]
 *   PATCH /api/lta-inspections?id=
 */

export type LtaStatus = 'PENDING' | 'BOOKED' | 'PASSED' | 'FAILED' | 'RENEWED';

export interface LtaInspection {
  id: string;
  vehicleNumber: string;
  status: LtaStatus | string;
  inspectionOpenDate: string | null;
  inspectionDueDate: string | null;
  /** Days until the inspection is due — negative when overdue. */
  daysLeft: number | null;
  /** Days until the next service is due (parallel signal). */
  svcDaysLeft: number | null;
  roadTaxExpiry: string | null;
  remarks: string | null;
  /** Optional joined vehicle model — present on some API rows. */
  model?: string | null;
}

export interface LtaListResponse {
  success: boolean;
  data: LtaInspection[];
  error?: string;
}

export interface LtaPatchResponse {
  success: boolean;
  error?: string;
}

/** Status options for the inline select + filter chips. */
export const STATUS_OPTIONS: { value: LtaStatus; label: string }[] = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'PASSED', label: 'Passed' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'RENEWED', label: 'Renewed' },
];

/** Tailwind tone classes per status, for the inline-select chrome + badges. */
export const STATUS_TONE: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  BOOKED: 'bg-blue-50 text-blue-700 border-blue-200',
  PASSED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAILED: 'bg-red-50 text-red-700 border-red-200',
  RENEWED: 'bg-violet-50 text-violet-700 border-violet-200',
};

/** "Days left" colour thresholds shared between desktop + mobile. */
export function daysLeftTone(days: number | null): string {
  if (days == null) return 'text-neutral-400';
  if (days < 0) return 'text-red-600 font-semibold';
  if (days < 14) return 'text-amber-600 font-semibold';
  return 'text-neutral-700';
}

/** Human label for a days-left value. */
export function daysLeftLabel(days: number | null): string {
  if (days == null) return '—';
  if (days < 0) return `${Math.abs(days)}d overdue`;
  return `${days}d`;
}

export type TestDriveOutcome = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export const OUTCOME_OPTIONS: { value: TestDriveOutcome; label: string }[] = [
  { value: 'PASS', label: 'Pass' },
  { value: 'FAIL', label: 'Fail' },
  { value: 'INCONCLUSIVE', label: 'Inconclusive' },
];
