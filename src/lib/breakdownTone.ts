/**
 * Chip tones and stamps for breakdown/recovery cases. Shared by the planner's
 * Breakdown Jobs table and the Recoveries case table so the same case reads
 * identically on both surfaces.
 */

/** Red for urgent/critical, amber for high, neutral otherwise. */
export function urgencyTone(urgency: string | null, severity: string): string {
  if (urgency === 'URGENT' || severity === 'CRITICAL') return 'bg-red-100 text-red-700';
  if (severity === 'HIGH') return 'bg-amber-100 text-amber-700';
  return 'bg-neutral-100 text-neutral-600';
}

export function incidentTypeTone(type: string | null): string {
  if (type === 'ACCIDENT') return 'bg-amber-100 text-amber-800 border border-amber-300';
  if (type === 'BREAKDOWN') return 'bg-red-100 text-red-700 border border-red-300';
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
  if (minutes < 60) return `${minutes}m ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m ago`;
}
