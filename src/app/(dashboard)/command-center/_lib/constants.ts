// Constants extracted from the command-center page.

/** Every lane a job can sit in. Lanes without `maxSlots` are untimed and
 *  uncapped — they never appear in SLOT_LIMITS, so the board guard, the
 *  calendar fill bars and the utilisation report all skip them. */
export const SLOT_META: { key: string; label: string; maxSlots?: number }[] = [
  { key: '0930', label: '0930 - 1000', maxSlots: 9 },
  { key: '1130', label: '1130 - 1200', maxSlots: 9 },
  { key: '1330', label: '1330 - 1400', maxSlots: 7 },
  { key: 'RETURNS', label: 'Open / Close Rental' },
  { key: 'TEST_DRIVE', label: 'Test Drive' },
  { key: 'WAITLIST', label: 'Wait List' },
  { key: 'BREAKDOWN', label: 'Breakdown' },
];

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
  { value: 'COMPLETED', label: 'Completed' },
];

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  WORKSHOP: 'Workshop',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-neutral-100 text-neutral-600',
  IN_PROGRESS: 'bg-amber-100 text-amber-700',
  WORKSHOP: 'bg-sky-100 text-sky-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

/** Map legacy command-center status keys to semantic StatusBadge tones. */
export const STATUS_TONE: Record<string, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  WORKSHOP: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

export const TASK_ROW: Record<string, string> = {
  TO_DO: 'bg-amber-100/70 hover:bg-amber-100',
  DONE: 'bg-emerald-100/70 hover:bg-emerald-100',
};

export const TASK_BADGE: Record<string, string> = {
  TO_DO: 'bg-amber-100 text-amber-700',
  DONE: 'bg-emerald-100 text-emerald-700',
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
