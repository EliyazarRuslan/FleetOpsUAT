/**
 * "Needs you" categorisation logic for command-center slots.
 *
 * Kept separate from NeedsYouStrip.tsx so the component file exports only the
 * component, keeping React Fast Refresh boundaries clean.
 */

export type SlotsMap = Record<string, Array<{
  id: string;
  jobPic: string | null;
  replacementVehicle: string | null;
  replacementDecision?: string | null;
  jobScope: string | null;
  status: string;
  vehicleNumber: string | null;
  carriedCount?: number;
}>>;

export type NeedsYouCategory = 'no-pic' | 'no-replacement' | 'carried';

/** Jobs past the point of needing planner action — same-day COMPLETED rows
 *  stay on the board for review, so status must be checked here. */
const SETTLED_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'READY_RETURN']);

type NeedsYouJob = SlotsMap[string][number];

/** A replacement is pending when the CCE explicitly decided one is NEEDED, or
 *  the decision is still open on breakdown/replacement work. Decision 'NONE'
 *  never counts. */
function replacementPending(job: Pick<NeedsYouJob, 'replacementDecision' | 'replacementVehicle' | 'jobScope'>, slotKey: string): boolean {
  const hasVehicle = !!job.replacementVehicle && job.replacementVehicle.trim() !== '';
  if (hasVehicle) return false;
  const decision = (job.replacementDecision ?? '').toUpperCase();
  if (decision === 'NEEDED') return true;
  if (decision !== '') return false; // NONE (or anything explicit) = decided, not pending
  const scope = (job.jobScope || '').toLowerCase();
  // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- String.prototype.includes (substring check), not array membership; Set would be inapplicable
  return scope.includes('replacement') || scope.includes('breakdown') || slotKey === 'BREAKDOWN';
}

export function computeNeedsYou(slots: SlotsMap) {
  let noPic = 0;
  let noReplacement = 0;
  let carried = 0;

  for (const [slotKey, jobs] of Object.entries(slots)) {
    for (const j of jobs) {
      if (SETTLED_STATUSES.has((j.status || '').toUpperCase())) continue;
      if (!j.jobPic || j.jobPic.trim() === '') noPic++;
      if (replacementPending(j, slotKey)) noReplacement++;
      if ((j.carriedCount ?? 0) > 0) carried++;
    }
  }

  return { noPic, noReplacement, carried, total: noPic + noReplacement + carried };
}

/**
 * Helper: given a job and the active filter, does it match?
 * Use this to dim/hide rows that don't match, or to decorate matching rows.
 */
export function jobMatchesNeedsYou(
  job: { jobPic: string | null; replacementVehicle: string | null; replacementDecision?: string | null; jobScope: string | null; status?: string; carriedCount?: number },
  slotKey: string,
  filter: NeedsYouCategory | null | undefined,
): boolean {
  if (!filter) return true;
  if (SETTLED_STATUSES.has((job.status || '').toUpperCase())) return false;
  if (filter === 'no-pic') return !job.jobPic || job.jobPic.trim() === '';
  if (filter === 'no-replacement') {
    return replacementPending({ replacementDecision: job.replacementDecision, replacementVehicle: job.replacementVehicle, jobScope: job.jobScope }, slotKey);
  }
  if (filter === 'carried') return (job.carriedCount ?? 0) > 0;
  return true;
}
