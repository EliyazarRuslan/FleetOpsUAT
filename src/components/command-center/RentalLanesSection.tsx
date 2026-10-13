'use client';

import type { ReactNode } from 'react';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import EmptyState from '@/components/ui/EmptyState';
import type { RentalState } from '@/lib/rentalState';
import BacklogRow, { type BacklogJob } from './BacklogRow';
import RentalStatePill from './RentalStatePill';
import BacklogSectionShell from './backlog/BacklogSectionShell';
import { useCollapsible } from './backlog/useCollapsible';
import { useSectionRunOrder, type RailRunOrder } from '@/app/(dashboard)/command-center/_lib/useSectionRunOrder';
import { RUN_ORDER_BLOCKED } from '@/app/(dashboard)/command-center/_lib/slotReorderState';
import { withGrip } from '@/app/(dashboard)/command-center/_components/run-order/withGrip';
import RunOrderA11y from '@/app/(dashboard)/command-center/_components/run-order/RunOrderA11y';

/** One lane under the "Open / Close Rental" section. */
export interface RentalLane {
  key: RentalState;
  label: string;
  jobs: BacklogJob[];
}

interface RentalLanesSectionProps {
  lanes: RentalLane[];
  openSignal?: number;
  expandedId?: string | null;
  renderExpanded?: (jobId: string) => ReactNode;
  /** Row action(s) for a job in a given lane. */
  renderAction: (job: BacklogJob, lane: RentalState) => ReactNode;
  onJobClick?: (jobId: string) => void;
  /** Planner context for each lane's run order; absent = no run order. */
  runOrder?: RailRunOrder;
}

function Lane({ lane, expandedId, renderExpanded, renderAction, onJobClick, runOrder: config }: Omit<RentalLanesSectionProps, 'lanes' | 'openSignal'> & { lane: RentalLane }) {
  const getFresh = useFreshRegistry();
  // Each lane is its own run order (Open, Close, Safekeeping).
  const runOrder = useSectionRunOrder({
    section: lane.key,
    date: config?.date ?? '',
    rows: lane.jobs,
    blockers: [config?.boardFiltered && RUN_ORDER_BLOCKED.filter],
    off: !config,
  });
  const api = runOrder.api;
  return (
    <div id={`backlog-lane-${lane.key.toLowerCase().replace('_', '-')}`} className="border-t border-[var(--color-warm-border)] first:border-t-0">
      <div className="group-band flex items-center justify-between px-4 py-1.5">
        <span className="group-band-label text-xs">{lane.label}</span>
        <span className="group-band-count">{lane.jobs.length}</span>
      </div>
      <RunOrderA11y api={api} />
      {lane.jobs.length === 0 ? (
        <EmptyState compact bare title={`No ${lane.label.toLowerCase()} jobs`} />
      ) : (
        <ul data-reorder-list className="divide-y divide-neutral-100">
          {runOrder.ordered.map((j, index) => (
            <BacklogRow
              key={j.id}
              job={j}
              isExpanded={expandedId === j.id}
              glow={glowClass(getFresh('detailing', j.id))}
              pill={<RentalStatePill timeSlot={lane.key} replacementVehicle={j.replacementVehicle} />}
              // react-doctor-disable-next-line react-doctor/no-render-in-render -- renderAction is a render-prop from the rail; each call site picks its own per-row action UI
              action={renderAction(j, lane.key)}
              onJobClick={onJobClick}
              renderExpanded={renderExpanded}
              reorder={api ? withGrip(api, api.row(j, index), j.vehicleNumber ?? '') : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * "Open / Close Rental" backlog section: one collapsible section holding the
 * three user-chosen lanes — Open Rental, Close Rental, Safekeeping Vehicle —
 * each with its own count. Assigning a replacement moves an Open Rental job
 * to Close Rental (server side).
 */
export default function RentalLanesSection({ lanes, openSignal = 0, ...rest }: RentalLanesSectionProps) {
  const { collapsed, toggle } = useCollapsible(false, openSignal);
  const total = lanes.reduce((n, l) => n + l.jobs.length, 0);
  return (
    <BacklogSectionShell id="backlog-open-rental" title="Open / Close Rental" count={total} collapsed={collapsed} onToggle={toggle}>
      {lanes.map((lane) => <Lane key={lane.key} lane={lane} {...rest} />)}
    </BacklogSectionShell>
  );
}
