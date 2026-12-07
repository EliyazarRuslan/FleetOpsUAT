/** The header alert: jobs still Unassigned within 24 hours of their start time. */

export const UNASSIGNED_ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AlertCandidate {
  kind: 'limousine' | 'chauffeur';
  id: string;
  jobCode: string;
  /** The job's start (pickup) instant, or null when it has no start time. */
  start: Date | null;
  unassigned: boolean;
}

export type UnassignedSoonJob = AlertCandidate & { start: Date };

/** Unassigned jobs starting in the next 24 hours (from now up to the start time), soonest first. */
export function unassignedStartingSoon(jobs: readonly AlertCandidate[], now: Date): UnassignedSoonJob[] {
  const from = now.getTime();
  const to = from + UNASSIGNED_ALERT_WINDOW_MS;
  return jobs
    .filter((j): j is UnassignedSoonJob => j.unassigned && j.start !== null && j.start.getTime() >= from && j.start.getTime() <= to)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** "in 45m", "in 3h 05m" — time left until the start. */
export function startsInText(start: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((start.getTime() - now.getTime()) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `in ${h}h ${String(m).padStart(2, '0')}m` : `in ${m}m`;
}
