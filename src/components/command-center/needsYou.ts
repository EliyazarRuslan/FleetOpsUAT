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

/** 'back-to-back' = an OPEN Back-To-Back (replacement A still owed): counted
 *  from the ledger, not the board — see withBackToBackFlags. */
export type NeedsYouCategory = 'no-pic' | 'no-replacement' | 'carried' | 'back-to-back';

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
  job: { jobPic: string | null; replacementVehicle: string | null; replacementDecision?: string | null; jobScope: string | null; status?: string; carriedCount?: number; backToBackOpen?: boolean },
  slotKey: string,
  filter: NeedsYouCategory | null | undefined,
): boolean {
  if (!filter) return true;
  // Any status: a source job is Ready To Return or Completed by design.
  if (filter === 'back-to-back') return job.backToBackOpen === true;
  if (SETTLED_STATUSES.has((job.status || '').toUpperCase())) return false;
  if (filter === 'no-pic') return !job.jobPic || job.jobPic.trim() === '';
  if (filter === 'no-replacement') {
    return replacementPending({ replacementDecision: job.replacementDecision, replacementVehicle: job.replacementVehicle, jobScope: job.jobScope }, slotKey);
  }
  if (filter === 'carried') return (job.carriedCount ?? 0) > 0;
  return true;
}

/**
 * Mark the board jobs that are the source or B job of an OPEN Back-To-Back
 * (`backToBackOpen`), so the 'back-to-back' chip can filter the board. Returns
 * the same array when no job is marked, so an empty ledger changes nothing.
 */
export function withBackToBackFlags<T extends { id: string }>(
  jobs: T[],
  openJobIds: ReadonlySet<string>,
): (T & { backToBackOpen?: boolean })[] {
  if (openJobIds.size === 0 || !jobs.some((j) => openJobIds.has(j.id))) return jobs;
  return jobs.map((j) => (openJobIds.has(j.id) ? { ...j, backToBackOpen: true } : j));
}
