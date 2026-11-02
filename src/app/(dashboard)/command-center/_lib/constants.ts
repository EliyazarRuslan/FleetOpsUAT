// Constants extracted from the command-center page.

import { SEMANTIC_TONE_CLASSES } from '@/components/ui/statusTones';

/** Every lane a job can sit in. Lanes without `maxSlots` are untimed and
 *  uncapped — they never appear in SLOT_LIMITS, so the board guard, the
 *  calendar fill bars and the utilisation report all skip them. */
export const SLOT_META: { key: string; label: string; maxSlots?: number }[] = [
  { key: '0930', label: '0930 - 1000', maxSlots: 9 },
  { key: '1130', label: '1130 - 1200', maxSlots: 9 },
  { key: '1330', label: '1330 - 1400', maxSlots: 7 },
  // The "Open / Close Rental" section (see @/lib/rentalState). RETURNS is the
  // merged lane — the pill derives from the replacement plate; the other three
  // are chosen explicitly.
  { key: 'RETURNS', label: 'Open / Close Rental' },
  { key: 'OPEN_RENTAL', label: 'Open Rental' },
  { key: 'CLOSE_RENTAL', label: 'Close Rental' },
  { key: 'SAFEKEEPING', label: 'Safekeeping Vehicle' },
  { key: 'TEST_DRIVE', label: 'Test Drive / Self Drive' },
  { key: 'WAITLIST', label: 'Wait List' },
  { key: 'BREAKDOWN', label: 'Breakdown' },
];

/** Human label for a lane key; unknown/blank keys read as their raw value so
 *  a panel never claims a job sits somewhere it doesn't. */
export function slotLabelOf(key: string): string {
  return SLOT_META.find((m) => m.key === key)?.label ?? key ?? '';
}

/** The three lanes under the "Open / Close Rental" section, in order. */
export const RENTAL_LANE_META = SLOT_META.filter((m) =>
  m.key === 'OPEN_RENTAL' || m.key === 'CLOSE_RENTAL' || m.key === 'SAFEKEEPING',
);

/** Untimed rail lane added alongside the merged rental lane. Kept as a named
 *  list so the rail, the Kanban columns and the Promote targets stay in step. */
export const EXTRA_BACKLOG_SLOT_META = SLOT_META.filter((m) => m.key === 'TEST_DRIVE');

export const TIMED_SLOT_META: { key: string; label: string; maxSlots?: number }[] = [
  { key: '0930', label: '0930 - 1000', maxSlots: 9 },
  { key: '1130', label: '1130 - 1200', maxSlots: 9 },
  { key: '1330', label: '1330 - 1400', maxSlots: 7 },
];

export const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WORKSHOP', label: 'Workshop' },
  { value: 'SAFEKEEPING', label: 'Safekeeping' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'FAILED', label: 'Failed' },
];

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  WORKSHOP: 'Workshop',
  SAFEKEEPING: 'Safekeeping',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
};

type StatusTone = 'neutral' | 'warning' | 'success' | 'danger' | 'info';

/** Map legacy command-center status keys to semantic StatusBadge tones. */
export const STATUS_TONE: Record<string, StatusTone> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  WORKSHOP: 'info',
  // Vehicle held at GBCR between legs — still an open job, like Workshop.
  SAFEKEEPING: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
  FAILED: 'danger',
};


/**
 * Status as a header badge: the same tone the status select is tinted with
 * (STATUS_TONE), and a readable label — "READY_RETURN" → "Ready return".
 */
export function jobStatusDisplay(status: string): { label: string; tone: StatusTone } {
  const label = STATUS_LABEL[status] ?? status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  return { label, tone: STATUS_TONE[status] ?? 'neutral' };
}

/** Tint classes for a status control, resolved through STATUS_TONE. */
export function statusTintClass(status: string): string {
  return SEMANTIC_TONE_CLASSES[STATUS_TONE[status] ?? 'neutral'];
}

export const TASK_ROW: Record<string, string> = {
  TO_DO: 'border-l-2 border-l-[var(--color-primary)] hover:bg-[var(--color-muted-bg)]',
  DONE: 'border-l-2 border-l-[var(--color-success)] bg-[var(--color-muted-bg)]',
};

/** Job Time dropdown options — half-hour steps across operating hours,
 *  HH:MM to match the values a native time input would produce. */
export const JOB_TIME_OPTIONS: string[] = Array.from({ length: 27 }, (_, i) => {
  const mins = 7 * 60 + i * 30; // 07:00 → 20:00
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
});

/** Coerce arbitrary values to string ('' for null/undefined). */
export function s(v: unknown): string { return String(v ?? ''); }
