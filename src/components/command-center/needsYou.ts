/**
 * "Needs you" categorisation logic for command-center slots.
 *
 * Kept separate from NeedsYouStrip.tsx so the component file exports only the
 * component, keeping React Fast Refresh boundaries clean.
 */

export type SlotsMap = Record<string, Array<{
  id: string;
  jobPic: string | null;
  pickUpBy: string | null;
  replacementVehicle: string | null;
  jobScope: string | null;
  status: string;
  vehicleNumber: string | null;
  carriedCount?: number;
}>>;

export type NeedsYouCategory = 'no-pic' | 'no-pickup' | 'no-replacement' | 'carried';

const TIMED_SLOTS = new Set(['0930', '1130', '1330']);

export function computeNeedsYou(slots: SlotsMap) {
  let noPic = 0;
  let noPickup = 0;
  let noReplacement = 0;
  let carried = 0;

  for (const [slotKey, jobs] of Object.entries(slots)) {
    for (const j of jobs) {
      if (!j.jobPic || j.jobPic.trim() === '') noPic++;
      if (TIMED_SLOTS.has(slotKey) && (!j.pickUpBy || j.pickUpBy.trim() === '')) noPickup++;
      const scope = (j.jobScope || '').toLowerCase();
      // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- String.prototype.includes (substring check), not array membership; Set would be inapplicable
      const needsRepl = scope.includes('replacement') || scope.includes('breakdown') || slotKey === 'BREAKDOWN';
      if (needsRepl && (!j.replacementVehicle || j.replacementVehicle.trim() === '')) noReplacement++;
      if ((j.carriedCount ?? 0) > 0) carried++;
    }
  }

  return { noPic, noPickup, noReplacement, carried, total: noPic + noPickup + noReplacement + carried };
}

/**
 * Helper: given a job and the active filter, does it match?
 * Use this to dim/hide rows that don't match, or to decorate matching rows.
 */
export function jobMatchesNeedsYou(
  job: { jobPic: string | null; pickUpBy: string | null; replacementVehicle: string | null; jobScope: string | null; carriedCount?: number },
  slotKey: string,
  filter: NeedsYouCategory | null | undefined,
): boolean {
  if (!filter) return true;
  if (filter === 'no-pic') return !job.jobPic || job.jobPic.trim() === '';
  if (filter === 'no-pickup')
    return TIMED_SLOTS.has(slotKey) && (!job.pickUpBy || job.pickUpBy.trim() === '');
  if (filter === 'no-replacement') {
    const scope = (job.jobScope || '').toLowerCase();
    const needsRepl =
      scope.includes('replacement') || scope.includes('breakdown') || slotKey === 'BREAKDOWN';
    return needsRepl && (!job.replacementVehicle || job.replacementVehicle.trim() === '');
  }
  if (filter === 'carried') return (job.carriedCount ?? 0) > 0;
  return true;
}
