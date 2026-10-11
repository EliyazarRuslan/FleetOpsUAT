import { fmtSgTime } from '@/lib/sgTime';

/** Placeholder for a traffic job that has no scheduled start yet. */
const UNSCHEDULED = 'TBD';

/**
 * "09:30" — a job's scheduled start as Singapore wall time. Formatting names
 * the zone, so a UTC-hosted server no longer shows times 8 hours early.
 */
export function trafficJobTime(scheduledStartAt: Date | null | undefined): string {
  return fmtSgTime(scheduledStartAt) || UNSCHEDULED;
}
