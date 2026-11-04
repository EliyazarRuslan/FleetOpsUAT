import type { SemanticTone } from '@/components/ui/StatusBadge';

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

/**
 * Status → canonical StatusBadge tone. One vocabulary for pills and for the
 * inline select chrome, so LTA statuses can't drift off the five --status-* tones.
 */
export const STATUS_TONE: Record<string, SemanticTone> = {
  PENDING: 'warning',
  BOOKED: 'info',
  PASSED: 'success',
  FAILED: 'danger',
  RENEWED: 'info',
};

/** Bordered-pill classes per tone. `.chip-*` are the shared token washes. */
const TONE_CHIP: Record<SemanticTone, string> = {
  success: 'chip-success',
  warning: 'chip-warning',
  danger: 'chip-danger',
  info: 'chip-info',
  neutral:
    'border border-[var(--color-warm-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
};

/** Chip classes for a status, falling back to the neutral tone. */
export function statusChipClass(status: string): string {
  return TONE_CHIP[STATUS_TONE[status] ?? 'neutral'];
}

/** "Days left" colour thresholds shared between desktop + mobile. */
export function daysLeftTone(days: number | null): string {
  if (days == null) return 'text-neutral-400';
  if (days < 0) return 'text-[var(--status-danger-fg)] font-semibold';
  if (days < 14) return 'text-[var(--status-warning-fg)] font-semibold';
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
