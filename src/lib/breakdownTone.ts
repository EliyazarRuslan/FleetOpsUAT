/**
 * Case age and pool ordering for breakdown/recovery cases (Recoveries page).
 * Badge tones live with the page in `recoveries/_lib/caseView.ts`; dates use
 * `@/lib/format/date`.
 */

/** Elapsed time since a case was reported, e.g. "45m ago" / "2h 5m ago". */
export function timeAgo(minutes: number): string {
  if (!Number.isFinite(minutes)) return 'Age unavailable';
  minutes = Math.max(0, Math.floor(minutes));
  if (minutes < 60) return `${minutes}m ago`;
  const h = Math.floor(minutes / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h ago`;
  const m = minutes % 60;
  return `${h}h ${m}m ago`;
}

type RecoveryPriority = { holderName: string | null; minutesSinceReport: number };

/** Shared-pool cases need assignment first; oldest reports lead each group. */
export function compareRecoveryCases(a: RecoveryPriority, b: RecoveryPriority): number {
  return Number(Boolean(a.holderName?.trim())) - Number(Boolean(b.holderName?.trim()))
    || b.minutesSinceReport - a.minutesSinceReport;
}
