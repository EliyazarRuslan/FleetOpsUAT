'use client';

import { startsInText, type UnassignedSoonJob } from '../_lib/unassignedSoon';

/** Top of the Limousine page, on every tab: the Job IDs of jobs still Unassigned
 *  within 24 hours of their start. Each ID opens that job. Shows nothing when there are none. */
export default function UnassignedJobsNotice({ jobs, now, onOpen }: { jobs: UnassignedSoonJob[]; now: Date; onOpen: (job: UnassignedSoonJob) => void }) {
  if (!jobs.length) return null;
  return (
    <section role="status" aria-labelledby="lj-unassigned-notice-heading" className="card border-l-4 border-l-[var(--color-danger)] px-5 py-4">
      <h2 id="lj-unassigned-notice-heading" className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--status-danger-fg)]">
        {jobs.length === 1 ? '1 job unassigned' : `${jobs.length} jobs unassigned`} — starting within 24 hours
      </h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {jobs.map((j) => (
          <li key={`${j.kind}:${j.id}`}>
            <button type="button" onClick={() => onOpen(j)} title={`Open ${j.kind === 'chauffeur' ? 'Chauffeur' : 'Limousine'} job #${j.jobCode}`}
              className="interactive inline-flex items-baseline gap-1.5 rounded-md border border-[var(--color-warm-border)] px-2.5 py-1 text-sm hover:border-[var(--color-danger)]">
              <span className="font-semibold tabular-nums text-ink">#{j.jobCode}</span>
              {j.kind === 'chauffeur' && <span className="text-xs text-neutral-500">Chauffeur</span>}
              <span className="text-xs font-semibold tabular-nums text-[var(--status-danger-fg)]">{startsInText(j.start, now)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
