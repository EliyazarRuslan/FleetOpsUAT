'use client';

import { useState } from 'react';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';

/**
 * BacklogRail — right-rail sidebar that pulls RETURNS, WAITLIST and
 * BREAKDOWN out of the slot list and treats them as distinct backlogs.
 *
 * Different treatments per type:
 *   - Breakdown: compact cards with a "Dispatch" button (wire up as needed)
 *   - Wait List: compact cards with a small up-arrow "Promote to slot"
 *   - Returns:   compact cards with status-ready pill
 *
 * Drop-in: wrap the existing slot-sections block in a 2-col grid at lg+,
 * and render this component in the right column. At smaller widths it
 * stacks below the slots.
 *
 * Usage in command-center/page.tsx:
 *
 *   <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-4">
 *     <div className="space-y-3">
 *       {TIMED_SLOTS.map(...)}  // just 0930/1130/1330 in main column
 *     </div>
 *     <BacklogRail
 *       returns={detail?.slots.RETURNS ?? []}
 *       waitlist={detail?.slots.WAITLIST ?? []}
 *       breakdown={detail?.slots.BREAKDOWN ?? []}
 *       onJobClick={(id) => setExpandedId(id)}
 *     />
 *   </div>
 */

interface BacklogJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  status: string;
  jobPic: string | null;
  replacementVehicle: string | null;
}

export default function BacklogRail({
  returns,
  waitlist,
  onJobClick,
  onPromote,
}: {
  returns: BacklogJob[];
  waitlist: BacklogJob[];
  onJobClick?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
}) {
  return (
    <aside
      className="space-y-3"
      aria-label="Backlog — Wait List, Returns"
    >
      {/* Wait List — can be promoted to a slot */}
      <BacklogSection
        tone="sky"
        title="Wait List"
        subtitle=""
        jobs={waitlist}
        empty="Wait list is clear"
        renderAction={(job) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPromote?.(job.id);
            }}
            className="interactive inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white px-2 py-1 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-50"
            title="Promote to a slot"
            aria-label={`Promote ${job.vehicleNumber || 'job'} to a slot`}
          >
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-7 7l7-7 7 7" />
            </svg>
            Promote
          </button>
        )}
        onJobClick={onJobClick}
      />

      {/* Rental — Promote to a slot (same UX as Wait List) */}
      <BacklogSection
        tone="green"
        title="Rental"
        subtitle=""
        jobs={returns}
        empty="No rental jobs today"
        renderAction={(job) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPromote?.(job.id);
            }}
            className="interactive inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
            title="Promote to a slot"
            aria-label={`Promote ${job.vehicleNumber || 'rental job'} to a slot`}
          >
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-7 7l7-7 7 7" />
            </svg>
            Promote
          </button>
        )}
        onJobClick={onJobClick}
      />
    </aside>
  );
}

// ── Internal section component ─────────────────────────────
function BacklogSection({
  tone,
  title,
  subtitle,
  jobs,
  empty,
  renderAction,
  onJobClick,
}: {
  tone: 'red' | 'amber' | 'neutral' | 'sky' | 'green';
  title: string;
  subtitle: string;
  jobs: BacklogJob[];
  empty: string;
  renderAction: (job: BacklogJob) => React.ReactNode;
  onJobClick?: (jobId: string) => void;
}) {
  // GBCR: section headers render on charcoal regardless of tone.
  // The tone prop is kept for semantic grouping / future accent use.
  void tone;
  const header = 'bg-[var(--color-charcoal)] text-white';

  const countBadge = {
    red: 'bg-white/25',
    amber: 'bg-white/25',
    neutral: 'bg-white/20',
    sky: 'bg-white/25',
    green: 'bg-white/25',
  }[tone];

  const [collapsed, setCollapsed] = useState(false);
  const panelId = `backlog-panel-${title.toLowerCase().replace(/\s+/g, '-')}`;
  const getFresh = useFreshRegistry();

  return (
    <section>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-t-md border-b-[3px] border-[var(--color-gb-gold)] px-4 py-2.5 text-left ${header} ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg
            className={`h-4 w-4 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-extrabold tracking-tight leading-tight">{title}</h3>
            {subtitle && <p className="text-xs leading-tight opacity-80">{subtitle}</p>}
          </div>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${countBadge}`}>
          {jobs.length}
        </span>
      </button>

      {collapsed ? null : jobs.length === 0 ? (
        <div id={panelId} className="flex min-h-[72px] items-center justify-center rounded-b-xl border border-t-0 border-neutral-200 bg-white px-3">
          <p className="text-center text-xs italic text-neutral-400">{empty}</p>
        </div>
      ) : (
        <ul id={panelId} className="divide-y divide-neutral-100 rounded-b-xl border border-t-0 border-neutral-200 bg-white">
          {jobs.map((j) => (
            <li key={j.id} className={glowClass(getFresh('detailing', j.id))}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onJobClick?.(j.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onJobClick?.(j.id);
                  }
                }}
                aria-label={`${j.vehicleNumber || 'Unknown vehicle'}${j.company ? ` — ${j.company}` : ''}`}
                className="interactive block w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-neutral-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-charcoal">
                      {j.vehicleNumber || '—'}
                    </p>
                    <p className="truncate text-xs text-neutral-500">
                      {j.company || '—'}
                    </p>
                    {j.jobScope && (
                      <p className="mt-0.5 truncate text-xs text-neutral-400">
                        {j.jobScope}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0">{renderAction(j)}</div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
