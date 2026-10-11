'use client';

import type { ReactNode } from 'react';

/** One untimed-lane job as the backlog rail renders it. */
export interface BacklogJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  status: string;
  jobPic: string | null;
  replacementVehicle: string | null;
  /** ISO date the job was placed on the waitlist (used for aging badge). */
  waitingSince?: string | null;
  /** Customer rejected the assigned replacement — job needs re-planning. */
  replRejected?: boolean;
}

/**
 * A backlog row: plate (+ optional pill), company, scope, the lane's action,
 * and — when expanded — the planner's job-detail panel beneath it.
 */
export default function BacklogRow({
  job: j,
  isExpanded,
  glow,
  pill,
  action,
  onJobClick,
  renderExpanded,
}: {
  job: BacklogJob;
  isExpanded: boolean;
  /** Fresh-job glow class from useFreshRegistry. */
  glow: string;
  pill?: ReactNode;
  action: ReactNode;
  onJobClick?: (jobId: string) => void;
  renderExpanded?: (jobId: string) => ReactNode;
}) {
  return (
    <li className={glow}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={renderExpanded ? isExpanded : undefined}
        onClick={() => onJobClick?.(j.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onJobClick?.(j.id);
          }
        }}
        aria-label={`${j.vehicleNumber || 'Unknown vehicle'}${j.company ? ` — ${j.company}` : ''}`}
        className={`interactive w-full cursor-pointer px-4 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40 ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/70'}`}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {renderExpanded && (
                <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              )}
              <p className="whitespace-nowrap text-sm font-medium tabular-nums text-charcoal">{j.vehicleNumber || '—'}</p>
              {pill}
            </div>
            <p className="truncate text-xs text-neutral-500" title={j.company ?? undefined}>{j.company || '—'}</p>
            {j.jobScope && <p className="mt-0.5 truncate text-xs text-neutral-500" title={j.jobScope}>{j.jobScope}</p>}
          </div>
          <div className="shrink-0">{action}</div>
        </div>
      </div>
      {/* Expanded job detail — the SAME panel the slot-table rows open,
          injected by the planner so this file stays type-agnostic. */}
      {/* react-doctor-disable-next-line react-doctor/no-render-in-render -- renderExpanded is a render-prop supplied by the planner page, which owns the DetailingJob type and the dispatch/send modal state; called for the single expanded row only */}
      {isExpanded && renderExpanded && <div>{renderExpanded(j.id)}</div>}
    </li>
  );
}
