import type { TimesheetDay } from './types';

/* ------------------------------------------------------------------ *
 * Derivations for one day row of the Employee Monthly Time Record.
 * ------------------------------------------------------------------ */

export const CELL = 'border-b border-[var(--color-warm-border)] px-2 py-1.5 text-center tabular-nums';

export interface DayRowFlags {
  isSunday: boolean;
  worked: boolean;
  hasOt: boolean;
  remarks: string;
  detailingCount: number;
  recoveryCount: number;
  rowBg: string;
}

function rowBackground(d: TimesheetDay, isSunday: boolean, isSaturday: boolean): string {
  if (d.publicHoliday) return 'bg-[var(--status-warning-bg)]';
  if (isSunday) return 'bg-neutral-50';
  if (isSaturday) return 'bg-[var(--color-cream)]/60';
  return 'bg-surface-raised';
}

export function dayRowFlags(d: TimesheetDay): DayRowFlags {
  const isSunday = d.weekday === 7;
  const isSaturday = d.weekday === 6;
  return {
    isSunday,
    worked: d.detailingJobs + d.breakdownJobs > 0,
    hasOt: d.otTimeIn !== '' || d.otTimeOut !== '',
    remarks: d.remarks ?? (isSunday ? 'Off' : ''),
    detailingCount: Math.max(d.detailCount - d.recoveryFormDetails, 0),
    recoveryCount: d.breakdownJobs + d.recoveryFormJobs,
    rowBg: rowBackground(d, isSunday, isSaturday),
  };
}

/** DOM id of a day row — the "Why this amount" evidence list scrolls to it. */
export const dayRowId = (date: string): string => `ts-day-${date}`;
