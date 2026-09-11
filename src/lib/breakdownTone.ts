/**
 * Chip tones and stamps for breakdown/recovery cases. Shared by the planner's
 * Breakdown Jobs table and the Recoveries case table so the same case reads
 * identically on both surfaces.
 */

/** Red for urgent/critical, amber for high, neutral otherwise. */
export function urgencyTone(urgency: string | null, severity: string): string {
  if (urgency === 'URGENT' || severity === 'CRITICAL')
    return 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]';
  if (severity === 'HIGH') return 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]';
  return 'bg-neutral-100 text-neutral-600';
}

export function incidentTypeTone(type: string | null): string {
  if (type === 'ACCIDENT')
    return 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[color-mix(in_srgb,var(--status-warning-fg)_30%,transparent)]';
  if (type === 'BREAKDOWN')
    return 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border border-[color-mix(in_srgb,var(--status-danger-fg)_30%,transparent)]';
  return 'bg-neutral-100 text-neutral-500 border border-neutral-300';
}

export function incidentTypeLabel(type: string | null): string {
  if (type === 'ACCIDENT') return 'Accident';
  if (type === 'BREAKDOWN') return 'Breakdown';
  return '—';
}

/** Reported-at stamp in SGT; an unparseable value falls back to its raw text. */
export function fmtReportedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-SG', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Singapore',
    });
  } catch {
    return iso;
  }
}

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
