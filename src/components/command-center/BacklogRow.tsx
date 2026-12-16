'use client';

import type { ReactNode } from 'react';
import { RowExpandButton, rowClickProps } from '@/components/ui/table';
import { reorderUnitProps, type RowGrip } from '@/app/(dashboard)/command-center/_components/run-order/withGrip';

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
  /** CCE-set section run order; null / absent = unranked. */
  laneRank?: number | null;
}

const PLATE_BUTTON = 'interactive rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

/** The row's keyboard control: an expand toggle when the row expands, else a plain button. */
function PlateButton({ job, isExpanded, expandable, onClick }: { job: BacklogJob; isExpanded: boolean; expandable: boolean; onClick: () => void }) {
  const plate = <span className="whitespace-nowrap text-sm font-medium tabular-nums text-ink">{job.vehicleNumber || '—'}</span>;
  const label = `${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}`;
  if (expandable) {
    return <RowExpandButton expanded={isExpanded} onToggle={onClick} label={label}>{plate}</RowExpandButton>;
  }
  return <button type="button" onClick={onClick} aria-label={label} className={`dashboard-touch ${PLATE_BUTTON}`}>{plate}</button>;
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
  reorder,
}: {
  job: BacklogJob;
  isExpanded: boolean;
  /** Fresh-job glow class from useFreshRegistry. */
  glow: string;
  pill?: ReactNode;
  action: ReactNode;
  onJobClick?: (jobId: string) => void;
  renderExpanded?: (jobId: string) => ReactNode;
  /** Section run order: the grip and the row's drag preview. */
  reorder?: RowGrip;
}) {
  return (
    <li {...reorderUnitProps(reorder, j.id, glow)}>
      <div
        {...rowClickProps(() => onJobClick?.(j.id))}
        className={`w-full cursor-pointer py-2 pr-4 text-left transition-colors ${reorder ? 'pl-1' : 'pl-4'} ${isExpanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-neutral-50/70'}`}
      >
        <div className="flex items-start gap-2">
          {reorder && <div className="shrink-0">{reorder.grip}</div>}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <PlateButton job={j} isExpanded={isExpanded} expandable={Boolean(renderExpanded)} onClick={() => onJobClick?.(j.id)} />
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
