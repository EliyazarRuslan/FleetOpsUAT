import type { TimesheetDay } from './types';

/**
 * True when a day of the time record carries anything worth reading: a job
 * (assigned, submitted or on a recovery form), an OT window, a keyed remark,
 * roster duty, an allowance, a deduction or a manual adjustment.
 */
export function dayHasActivity(d: TimesheetDay): boolean {
  const counts =
    d.detailingJobs + d.breakdownJobs + d.recoveryFormJobs + d.detailCount + d.assignedJobs + d.jobRefs.length;
  return (
    counts > 0 ||
    d.otTimeIn !== '' ||
    d.otTimeOut !== '' ||
    (d.remarks ?? '').trim() !== '' ||
    d.rosterSlot != null ||
    d.allowanceTotal > 0 ||
    d.incentiveDeduction > 0 ||
    d.lineDeductions > 0 ||
    d.hasAdjustment
  );
}

/** Days to render: all of them, or only active ones plus the day being edited. */
export function visibleDays(days: readonly TimesheetDay[], hideIdle: boolean, keepDate: string | null): TimesheetDay[] {
  if (!hideIdle) return [...days];
  return days.filter((d) => d.date === keepDate || dayHasActivity(d));
}
