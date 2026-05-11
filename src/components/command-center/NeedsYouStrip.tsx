'use client';

/**
 * NeedsYouStrip — compressed actionable line surfacing jobs that need a
 * human decision right now.
 *
 * Counts three categories:
 *   - Jobs without PIC
 *   - Jobs without pickUpBy assigned (in timed slots only)
 *   - Jobs with status IN_PROGRESS but no replacement vehicle, for
 *     breakdown/replacement-scope work
 *
 * Clicking a chip calls onFilter with the category key. The page can
 * implement filtering by narrowing the slots view.
 *
 * Drop-in: render above the search bar in command-center/page.tsx, passing
 * the current `detail.slots` map.
 */

type SlotsMap = Record<string, Array<{
  id: string;
  jobPic: string | null;
  pickUpBy: string | null;
  replacementVehicle: string | null;
  jobScope: string | null;
  status: string;
  vehicleNumber: string | null;
}>>;

export type NeedsYouCategory = 'no-pic' | 'no-pickup' | 'no-replacement';

const TIMED_SLOTS = new Set(['0930', '1130', '1330']);

export function computeNeedsYou(slots: SlotsMap) {
  let noPic = 0;
  let noPickup = 0;
  let noReplacement = 0;

  for (const [slotKey, jobs] of Object.entries(slots)) {
    for (const j of jobs) {
      if (!j.jobPic || j.jobPic.trim() === '') noPic++;
      if (TIMED_SLOTS.has(slotKey) && (!j.pickUpBy || j.pickUpBy.trim() === '')) noPickup++;
      const scope = (j.jobScope || '').toLowerCase();
      // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- String.prototype.includes (substring check), not array membership; Set would be inapplicable
      const needsRepl = scope.includes('replacement') || scope.includes('breakdown') || slotKey === 'BREAKDOWN';
      if (needsRepl && (!j.replacementVehicle || j.replacementVehicle.trim() === '')) noReplacement++;
    }
  }

  return { noPic, noPickup, noReplacement, total: noPic + noPickup + noReplacement };
}

export default function NeedsYouStrip({
  slots,
  activeFilter,
  onFilter,
}: {
  slots: SlotsMap;
  activeFilter?: NeedsYouCategory | null;
  onFilter?: (cat: NeedsYouCategory | null) => void;
}) {
  const { noPic, noPickup, noReplacement, total } = computeNeedsYou(slots);

  if (total === 0) return null;

  const chip = (
    cat: NeedsYouCategory,
    count: number,
    label: string,
  ) => {
    if (count === 0) return null;
    const active = activeFilter === cat;
    return (
      <button
        type="button"
        onClick={() => onFilter?.(active ? null : cat)}
        className={`interactive inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
          active
            ? 'border-red-400 bg-red-500 text-white'
            : 'border-red-200 bg-white text-red-700 hover:border-red-300 hover:bg-red-50'
        }`}
        aria-pressed={active}
      >
        <span className={`tabular-nums ${active ? '' : 'text-red-600'}`}>{count}</span>
        <span className="font-medium opacity-90">{label}</span>
      </button>
    );
  };

  return (
    <div
      role="region"
      aria-label={`${total} jobs need attention`}
      className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50/60 px-3 py-2"
    >
      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-red-700">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-red-500" />
        </span>
        Needs you
      </span>

      {chip('no-pic', noPic, noPic === 1 ? 'job without PIC' : 'jobs without PIC')}
      {chip('no-pickup', noPickup, noPickup === 1 ? 'pickup unassigned' : 'pickups unassigned')}
      {chip(
        'no-replacement',
        noReplacement,
        noReplacement === 1 ? 'replacement pending' : 'replacements pending',
      )}

      {activeFilter && (
        <button
          type="button"
          onClick={() => onFilter?.(null)}
          className="ml-auto text-xs font-semibold text-red-700 hover:text-red-900 underline underline-offset-2"
        >
          Clear filter
        </button>
      )}
    </div>
  );
}

/**
 * Helper: given a job and the active filter, does it match?
 * Use this to dim/hide rows that don't match, or to decorate matching rows.
 */
export function jobMatchesNeedsYou(
  job: { jobPic: string | null; pickUpBy: string | null; replacementVehicle: string | null; jobScope: string | null },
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
  return true;
}
