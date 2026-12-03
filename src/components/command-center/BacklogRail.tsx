'use client';

import { useState } from 'react';
import { RowActions, type RowAction } from '@/components/ui/table';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import ListPager from './ListPager';
import BacklogRow, { type BacklogJob } from './BacklogRow';
import RentalLanesSection, { type RentalLane } from './RentalLanesSection';
import BacklogSectionShell from './backlog/BacklogSectionShell';
import WaitListSection from './backlog/WaitListSection';
import CancelledSection, { type CancelledBacklogJob } from './backlog/CancelledSection';
import { useCollapsible } from './backlog/useCollapsible';
import { pageWindow } from './backlog/backlogAge';
import type { LaneSection } from '@/lib/laneOrder';
import { useSectionRunOrder, type RailRunOrder } from '@/app/(dashboard)/command-center/_lib/useSectionRunOrder';
import { RUN_ORDER_BLOCKED } from '@/app/(dashboard)/command-center/_lib/slotReorderState';
import { withGrip } from '@/app/(dashboard)/command-center/_components/run-order/withGrip';
import RunOrderA11y from '@/app/(dashboard)/command-center/_components/run-order/RunOrderA11y';

/**
 * BacklogRail — the untimed lanes as distinct backlogs: Wait List,
 * Open / Close Rental, Test Drive / Self Drive, then Cancelled.
 *
 * Wait List grew unbounded (122+ items) so it carries triage controls:
 * search, age-bucket filters, sort, and a pinned "Critical (7+ days)" group.
 * Cancelled sits last: an inert archive kept only so a CCE can reopen a job
 * back onto the Wait List.
 */

const NO_ACTIONS: RowAction[] = [];
const NO_JOBS: BacklogJob[] = [];
const NO_CANCELLED: CancelledBacklogJob[] = [];

interface BacklogRailProps {
  /** The "Open / Close Rental" section's three lanes (Open, Close, Safekeeping). */
  rentalLanes: RentalLane[];
  /** Duplicate a rental job into another rental lane. */
  onDuplicate?: (jobId: string, lane: RentalLane['key']) => void;
  /** TEST_DRIVE lane — uncapped, cross-day, same treatment as the rental lane. */
  testDrive?: BacklogJob[];
  waitlist: BacklogJob[];
  /** Cancelled jobs for the board's date window — reopenable, never scheduled. */
  cancelled?: CancelledBacklogJob[];
  onJobClick?: (jobId: string) => void;
  /** Wait List / Cancelled row opened (those rows have no inline panel) —
   *  defaults to `onJobClick`. */
  onOpenJob?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
  /** Ask the planner to reopen a cancelled job (it owns the confirm + PATCH). */
  onReopen?: (jobId: string) => void;
  /** False greys the Reopen buttons; the server enforces regardless. */
  canReopen?: boolean;
  /** Job currently being reopened — its button shows the in-flight state. */
  reopeningId?: string | null;
  /** Bump to force the sections open (KPI tile click on the planner). */
  openSignal?: number;
  /** Row currently expanded into the full job-detail panel. */
  expandedId?: string | null;
  /** Planner-supplied job-detail panel for the expanded row. */
  renderExpanded?: (jobId: string) => React.ReactNode;
  /** Planner context for the sections' run order; absent = no run order. */
  runOrder?: RailRunOrder;
}

/** Promote (to a timed slot) as the one visible action; extras behind ⋮. */
function LaneActions({ job, noun, onPromote, extra = NO_ACTIONS }: { job: BacklogJob; noun: string; onPromote?: (jobId: string) => void; extra?: RowAction[] }) {
  return (
    // Row click expands the job — keep action clicks from bubbling into it.
    <span onClick={(e) => e.stopPropagation()}>
      <RowActions
        ariaLabel={`Actions for ${job.vehicleNumber || noun}`}
        primary={{ label: 'Promote', onClick: () => onPromote?.(job.id) }}
        items={extra}
      />
    </span>
  );
}

// ── Generic paged lane (Test Drive / Self Drive) ──
function BacklogSection({ title, section, jobs, empty, renderAction, onJobClick, openSignal = 0, expandedId = null, renderExpanded, runOrder: config }: {
  title: string;
  /** The lane's run-order section. */
  section: LaneSection;
  jobs: BacklogJob[];
  empty: string;
  renderAction: (job: BacklogJob) => React.ReactNode;
  onJobClick?: (jobId: string) => void;
  openSignal?: number;
  expandedId?: string | null;
  renderExpanded?: (jobId: string) => React.ReactNode;
  runOrder?: RailRunOrder;
}) {
  const { collapsed, toggle } = useCollapsible(false, openSignal);
  const [page, setPage] = useState(0);
  const runOrder = useSectionRunOrder({ section, date: config?.date ?? '', rows: jobs, blockers: [config?.boardFiltered && RUN_ORDER_BLOCKED.filter], off: !config });
  const { pageCount, current, start, visible } = pageWindow(runOrder.ordered, page);
  const api = runOrder.api;
  const rowOf = api?.bind(visible, start);
  const slug = title.toLowerCase().replace(/\s+/g, '-');
  const getFresh = useFreshRegistry();
  return (
    <BacklogSectionShell id={`backlog-${slug}`} title={title} count={jobs.length} collapsed={collapsed} onToggle={toggle} empty={jobs.length === 0 ? empty : null}>
      <RunOrderA11y api={api} />
      <ul data-reorder-list className="divide-y divide-neutral-100">
        {visible.map((j, index) => (
          <BacklogRow
            key={j.id}
            job={j}
            isExpanded={expandedId === j.id}
            glow={glowClass(getFresh('detailing', j.id))}
            // react-doctor-disable-next-line react-doctor/no-render-in-render -- renderAction is a render-prop passed in by the parent; each call site picks its own per-row action UI
            action={renderAction(j)}
            onJobClick={onJobClick}
            renderExpanded={renderExpanded}
            reorder={api && rowOf ? withGrip(api, rowOf(j, index), j.vehicleNumber ?? '') : undefined}
          />
        ))}
      </ul>
      <ListPager page={current} pageCount={pageCount} rangeStart={start + 1} rangeEnd={start + visible.length} total={jobs.length} onPage={setPage} label={title.toLowerCase()} />
    </BacklogSectionShell>
  );
}

export default function BacklogRail({
  rentalLanes,
  testDrive = NO_JOBS,
  waitlist,
  cancelled = NO_CANCELLED,
  onJobClick,
  onOpenJob,
  onPromote,
  onCancel,
  onReopen,
  canReopen = true,
  reopeningId = null,
  openSignal = 0,
  expandedId = null,
  renderExpanded,
  onDuplicate,
  runOrder,
}: BacklogRailProps) {
  const openJob = onOpenJob ?? onJobClick;
  return (
    <aside className="cc-rail space-y-3" aria-label="Backlog — Wait List, Open / Close Rental, Test Drive / Self Drive, Cancelled">
      <WaitListSection jobs={waitlist} onJobClick={openJob} onPromote={onPromote} onCancel={onCancel} openSignal={openSignal} runOrder={runOrder} />

      {/* Open / Close Rental — three lanes the CCE picks. Assigning a
          replacement moves Open → Close. */}
      <RentalLanesSection
        lanes={rentalLanes}
        runOrder={runOrder}
        openSignal={openSignal}
        expandedId={expandedId}
        renderExpanded={renderExpanded}
        renderAction={(job, lane) => (
          <LaneActions
            job={job}
            noun="rental job"
            onPromote={onPromote}
            extra={onDuplicate ? [{ label: 'Duplicate to another lane', onClick: () => onDuplicate(job.id, lane) }] : []}
          />
        )}
        onJobClick={onJobClick}
      />

      <BacklogSection
        title="Test drive / self drive"
        section="TEST_DRIVE"
        runOrder={runOrder}
        jobs={testDrive}
        empty="No test-drive / self-drive jobs today"
        openSignal={openSignal}
        expandedId={expandedId}
        renderExpanded={renderExpanded}
        renderAction={(job) => <LaneActions job={job} noun="test-drive job" onPromote={onPromote} />}
        onJobClick={onJobClick}
      />

      <CancelledSection
        jobs={cancelled}
        onJobClick={openJob}
        onReopen={onReopen}
        canReopen={canReopen}
        reopeningId={reopeningId}
        openSignal={openSignal}
      />
    </aside>
  );
}

