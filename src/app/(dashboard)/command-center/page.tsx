'use client';

import { useState, useSyncExternalStore, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from '@/components/ui/Toast';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import SaveBar from '@/components/ui/SaveBar';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import NeedsYouStrip from '@/components/command-center/NeedsYouStrip';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import BacklogRail from '@/components/command-center/BacklogRail';
import SlaBreachBanner from '@/components/dashboard/SlaBreachBanner';
import PromoteModal from '@/components/command-center/PromoteModal';
import JobExpandModal, { type JobExpandData } from '@/components/command-center/JobExpandModal';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import RunnerRevokeModal from '@/components/command-center/RunnerRevokeModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ExportButton from '@/components/ui/ExportButton';

import type { CancelledJob, DetailingJob, DetailingResponse, PlannerView, SendTarget, WaitlistJob } from './_lib/types';
import { isPlannerView } from './_lib/types';
import { EXTRA_BACKLOG_SLOT_META, SLOT_META, TIMED_SLOT_META } from './_lib/constants';
import { useSlotCapacities } from './_lib/useSlotCapacities';
import { normalizeWorkshopScopes } from './_lib/workshopScopes';
import PlannerHeader from './_components/PlannerHeader';
import SummaryStrip from './_components/SummaryStrip';
import SlotTablePanel from './_components/SlotTablePanel';
import KanbanView from './_components/KanbanView';
import CalendarView from './_components/CalendarView';
import ReturnVehiclesSection from './_components/ReturnVehiclesSection';
import JobDetailExpanded from './_components/JobDetailExpanded';
import DispatchToMobileModal from '@/components/recoveries/DispatchToMobileModal';
import GlobalSearchResults from './_components/GlobalSearchResults';
import CreateJobModal from './_components/CreateJobModal';
import BreakdownJobsSection from './_components/BreakdownJobsSection';

/** The uncapped, cross-day rail lanes — the merged Open / Close Rental lane
 *  and Test Drive. Jobs here can be promoted onto a timed slot, and their rows
 *  expand into the same detail panel a slot row does. */
const UNTIMED_RAIL_SLOTS = ['RETURNS', 'TEST_DRIVE'] as const;

// localStorage-backed view preference as an external store: the server
// snapshot is always 'table', so server HTML and the hydration render match;
// the stored view kicks in right after hydration.
const CC_VIEW_KEY = 'cc-view';
let viewListeners: Array<() => void> = [];
function subscribeView(cb: () => void) {
  viewListeners = [...viewListeners, cb];
  window.addEventListener('storage', cb);
  return () => {
    viewListeners = viewListeners.filter((l) => l !== cb);
    window.removeEventListener('storage', cb);
  };
}
function notifyViewListeners() {
  for (const l of viewListeners) l();
}
function getViewSnapshot(): PlannerView {
  const stored = localStorage.getItem(CC_VIEW_KEY);
  return isPlannerView(stored) ? stored : 'table';
}
function getServerViewSnapshot(): PlannerView {
  return 'table';
}
function setViewPersist(v: PlannerView) {
  try { localStorage.setItem(CC_VIEW_KEY, v); } catch {}
  notifyViewListeners();
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- dashboard orchestrator coordinating kanban/table/breakdown sections; sub-components already extracted, parent holds modal targets
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- 17 useStates are independent modal target slots (promote, send, revoke, reopen, etc.); each modal owns its own data shape
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
function CommandCenterPageInner() {
  const queryClient = useQueryClient();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const { canCreate, canDo } = useModulePermissions('detailing');
  // Capacities as Traffic has them set; the SLOT_META numbers are the fallback
  // until the first fetch lands.
  const slotCapacities = useSlotCapacities();
  const timedSlots = TIMED_SLOT_META.map((m) => ({ ...m, maxSlots: slotCapacities?.[m.key] ?? m.maxSlots }));
  // TODO: refactor to useReducer (17 useState — large dashboard with mixed modal/view/filter/dnd concerns)
  const [promoteJob, setPromoteJob] = useState<WaitlistJob | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<{ job: DetailingJob; timeSlot: string; mode: 'REASSIGN' | 'CANCEL' } | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [expandedKanbanJob, setExpandedKanbanJob] = useState<JobExpandData | null>(null);
  // Saved view lives in localStorage, read via useSyncExternalStore so the
  // server (and first client render) always shows 'table' — no hydration
  // mismatch — then flips to the stored view once hydrated.
  const view = useSyncExternalStore(subscribeView, getViewSnapshot, getServerViewSnapshot);
  // Deep-link support: /command-center?date=YYYY-MM-DD (e.g. from SLA breach banner).
  const dateParam = searchParams.get('date');
  const validDateParam = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
  const [date, setDate] = useState(() => validDateParam ?? todaySg());
  // Same-route navigation (banner rendered on this page) updates the param
  // without remounting — adjust state during render to follow it.
  const [seenDateParam, setSeenDateParam] = useState(validDateParam);
  if (validDateParam !== seenDateParam) {
    setSeenDateParam(validDateParam);
    if (validDateParam) setDate(validDateParam);
  }
  const [picFilter, setPicFilter] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingSlot, setAddingSlot] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalSlot, setCreateModalSlot] = useState<string | undefined>(undefined);
  const [needsYouFilter, setNeedsYouFilter] = useState<NeedsYouCategory | null>(null);
  // Cancelled-lane reopen: the row that is pending confirmation, and the one
  // whose request is in flight.
  const [reopenTarget, setReopenTarget] = useState<CancelledJob | null>(null);
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  // Dispatch modal for a job expanded from the backlog rail. The slot panels
  // and the Ready To Return section each own their own; the rail's panel is
  // rendered from here, so its modal lives here too.
  const [railDispatchTarget, setRailDispatchTarget] = useState<{
    jobId: string;
    vehicleNumber: string | null;
  } | null>(null);

  const queryParams = new URLSearchParams({
    date,
    ...(picFilter && { pic: picFilter }),
    ...(search && { q: search }),
  }).toString();

  const { data, isLoading, isError, isFetching, refetch } = useQuery<DetailingResponse>({
    queryKey: ['detailing', date, picFilter, search],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?${queryParams}`);
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
    refetchInterval: 15_000,
    staleTime: 5_000,
  });


  // Wait List — date-less; holds rows across days until promoted.
  const { data: waitlistData } = useQuery<{ success: boolean; data: WaitlistJob[] }>({
    queryKey: ['detailing-waitlist'],
    queryFn: async () => {
      const res = await fetch('/api/detailing/waitlist');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 10_000,
  });

  // Open breakdown count — surfaced in KPI strip.
  const { data: breakdownsData } = useQuery<{ success: boolean; data: unknown[] }>({
    queryKey: ['breakdowns-open'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?status=OPEN');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
  const waitlistCount = waitlistData?.data?.length ?? 0;
  const breakdownCount = breakdownsData?.data?.length ?? 0;

  // Tomorrow's slot occupancy — used by PromoteModal for capacity display.
  const tomorrowIso = addDaysIso(todaySg(), 1);
  const { data: tomorrowDetail } = useQuery<DetailingResponse>({
    queryKey: ['detailing', tomorrowIso, '', ''],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?date=${tomorrowIso}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 30_000,
  });

  // ── Staged inline edits ──────────────────────────────────
  // Buffer field edits locally (shown optimistically) and persist on Save.
  const { stage: handleSave, save, discard, isDirty, count, saving } = useStagedEdits({
    queryKey: ['detailing'],
    silentSuccess: true,
    patchRow: async (id, fields) => {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const data = old as DetailingResponse | undefined;
      if (!data) return old;
      const newSlots = { ...data.data.slots };
      for (const slotKey of Object.keys(newSlots)) {
        newSlots[slotKey] = newSlots[slotKey].map((j) =>
          j.id === id ? { ...j, [field]: value } : j,
        );
      }
      const newReturned = (data.data.returned ?? []).map((j) =>
        j.id === id ? { ...j, [field]: value } : j,
      );
      return { ...data, data: { ...data.data, slots: newSlots, returned: newReturned } };
    },
  });

  useUnsavedGuard(isDirty);

  const detail = data?.data;
  const summary = detail?.summary;

  // Active search must actually SHOW its hits: force slot panels open
  // (ignoring the user's collapse state) and, when exactly one job matches,
  // auto-expand its detail row. Adjust-state-during-render with a seen-guard
  // (same pattern as the date deep-link above) so it fires once per result set.
  const searchActive = search.trim() !== '';
  const searchHits = searchActive && detail ? Object.values(detail.slots).flat() : [];
  const soleHitId = searchHits.length === 1 ? searchHits[0].id : null;
  const [seenSoleHit, setSeenSoleHit] = useState<string | null>(null);
  if (soleHitId !== seenSoleHit) {
    setSeenSoleHit(soleHitId);
    if (soleHitId) setExpandedId(soleHitId);
  }
  const invalidateDetailing = () => queryClient.invalidateQueries({ queryKey: ['detailing'] });
  const toggleCollapse = (key: string) => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  // KPI card clicks → jump to the matching section (table view only renders
  // them): switch view, force the section open, then smooth-scroll to it.
  const [readyReturnOpenSignal, setReadyReturnOpenSignal] = useState(0);
  const [backlogOpenSignal, setBacklogOpenSignal] = useState(0);
  // Search hit on a breakdown-lane job — flash the matching vehicle row in the
  // red Breakdown Jobs panel (those jobs have no slot-table row to expand).
  const [breakdownHighlight, setBreakdownHighlight] = useState<string | null>(null);
  const jumpToSection = (id: string, prepare?: () => void) => {
    if (view !== 'table') setViewPersist('table');
    prepare?.();
    setTimeout(() => {
      const el = document.getElementById(id);
      // scrollIntoView scroll-chains into the overflow-hidden html/body (the
      // dashboard is a fixed-viewport shell) and strands the document at a
      // phantom offset with no scrollbar to recover — scroll only the
      // dashboard <main> container instead.
      const container = el?.closest('main');
      if (!el || !container) return;
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const top = container.scrollTop + el.getBoundingClientRect().top - container.getBoundingClientRect().top - 16;
      container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }, 100);
  };
  const jumpToBreakdowns = () =>
    jumpToSection('breakdown-jobs', () => setCollapsed((prev) => ({ ...prev, BREAKDOWNS: false })));
  const jumpToReadyReturn = () =>
    jumpToSection('ready-return-vehicles', () => setReadyReturnOpenSignal((n) => n + 1));
  const jumpToSlot = (slotKey: string) =>
    jumpToSection(`slot-section-${slotKey}`, () => setCollapsed((prev) => ({ ...prev, [slotKey]: false })));
  const jumpToWaitlist = () =>
    jumpToSection('backlog-wait-list', () => setBacklogOpenSignal((n) => n + 1));
  const jumpToOpenRental = () =>
    jumpToSection('backlog-open-rental', () => setBacklogOpenSignal((n) => n + 1));

  // Reopen a cancelled job → status back to PENDING on the Wait List, dated
  // today so its aging badge restarts. Confirmed first: it puts a job the CCE
  // team had written off back into the live queue.
  const reopenCancelled = async () => {
    if (!reopenTarget) return;
    const { id, vehicleNumber } = reopenTarget;
    setReopeningId(id);
    try {
      const res = await fetch(`/api/detailing/${encodeURIComponent(id)}/reopen-cancelled`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Reopen failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Reopen failed');
      toast.success(`${vehicleNumber || 'Job'} reopened — now on the Wait List`);
      setReopenTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reopen failed');
    } finally {
      setReopeningId(null);
    }
  };
  // Total Jobs → top of the job list (first slot panel), all slots open.
  const jumpToTotal = () =>
    jumpToSection(`slot-section-${TIMED_SLOT_META[0].key}`, () => setCollapsed({}));

  return (
    <div className="page-container-fluid space-y-3 animate-fade-in">
      {/* Planner header merged flush under the app top bar (negative top
          margin swallows the dashboard main's padding — must stay the FIRST
          in-flow child). SaveBar is a fixed pill, SlaBreachBanner renders
          below the header when active. Scrolls with the page. */}
      <div className="-mt-4 sm:-mt-6 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-3 space-y-3">
        <PlannerHeader
          date={date}
          setDate={setDate}
          pics={detail?.pics ?? []}
          picFilter={picFilter}
          setPicFilter={setPicFilter}
          view={view}
          setView={setViewPersist}
          onAddJob={() => { setCreateModalSlot(undefined); setShowCreateModal(true); }}
          canCreate={canCreate}
        />

        {summary && (
          <SummaryStrip
            summary={summary}
            detail={detail}
            waitlistCount={waitlistCount}
            breakdownCount={breakdownCount}
            readyReturnCount={(detail?.returned ?? []).length}
            isSaving={saving}
            onTotalClick={jumpToTotal}
            onSlotClick={jumpToSlot}
            onWaitlistClick={jumpToWaitlist}
            onOpenRentalClick={jumpToOpenRental}
            onBreakdownClick={jumpToBreakdowns}
            onReadyReturnClick={jumpToReadyReturn}
          />
        )}
      </div>

      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
      <SlaBreachBanner />

      {detail && (
        <NeedsYouStrip
          slots={detail.slots}
          activeFilter={needsYouFilter}
          onFilter={setNeedsYouFilter}
        />
      )}

      {/* ── SEARCH BAR + INLINE STATUS ── */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label="Search jobs by vehicle, company, scope, driver, or detail ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vehicle, company, scope, driver, detail ID..."
              className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 pr-9 text-xs focus:border-charcoal focus:outline-none"
            />
            {isLoading && (
              <output className="absolute inset-y-0 right-2 flex items-center" aria-busy="true" aria-label="Loading">
                <div className="size-4 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
              </output>
            )}
          </div>

          <ExportButton
            items={[{ type: 'command-center', label: 'Command Center Jobs' }]}
            disabled={!canDo('export')}
            title={canDo('export') ? undefined : 'Not permitted for your role'}
          />

          {isError && (
            <ErrorInlineAlert
              tone="danger"
              message="Couldn’t load detailing data."
              action={
                <button
                  type="button"
                  onClick={() => refetch()}
                  disabled={isFetching}
                  className="font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-60"
                >
                  {isFetching ? 'Retrying…' : 'Retry'}
                </button>
              }
            />
          )}
        </div>

        {isLoading && !detail && (
          <output
            aria-label="Loading detailing data"
            className="block h-0.5 w-full overflow-hidden rounded-full bg-neutral-100"
          >
            <div className="h-full w-1/3 animate-pulse rounded-full bg-charcoal/60" />
          </output>
        )}

        {/* Cross-day hits — the planner GET is date-scoped; this band finds
            the vehicle on ANY date and jumps the board there. */}
        {searchActive && (
          <GlobalSearchResults
            query={search}
            currentDate={date}
            onGo={(hit) => {
              setDate(hit.jobDate);
              setSearch('');
              if (hit.timeSlot === 'BREAKDOWN') {
                // Breakdown-lane jobs render in the red panel (breakdown_cases),
                // not a slot table — scroll there and flash the vehicle row.
                const veh = hit.vehicleNumber ?? null;
                setBreakdownHighlight(veh);
                window.setTimeout(
                  () => setBreakdownHighlight((cur) => (cur === veh ? null : cur)),
                  6000,
                );
                jumpToBreakdowns();
                return;
              }
              setExpandedId(hit.id);
              // The expanded row only exists on the table — land the CCE there.
              if (view !== 'table') setViewPersist('table');
            }}
          />
        )}
      </div>

      {/* ── CALENDAR VIEW — month at a glance; picking a day opens its board ── */}
      {view === 'calendar' && (
        <CalendarView
          selectedDate={date}
          onPickDate={(iso) => { setDate(iso); setViewPersist('table'); }}
        />
      )}

      {/* ── KANBAN VIEW ── */}
      {view === 'kanban' && detail && (
        <KanbanView
          detail={detail}
          date={date}
          waitlist={waitlistData?.data ?? []}
          breakdowns={(breakdownsData?.data ?? []) as Parameters<typeof KanbanView>[0]['breakdowns']}
          setExpandedKanbanJob={setExpandedKanbanJob}
          setExpandedId={setExpandedId}
          switchToTableView={() => setViewPersist('table')}
        />
      )}

      {expandedKanbanJob && (
        <JobExpandModal
          job={expandedKanbanJob}
          onClose={() => setExpandedKanbanJob(null)}
          onEdit={(id) => {
            setExpandedKanbanJob(null);
            setExpandedId(id);
            setViewPersist('table');
          }}
        />
      )}

      {/* ── TABLE / LIST VIEW ── */}
      {view === 'table' && timedSlots.map((sm, idx) => (
        <SlotTablePanel
          key={sm.key}
          slot={sm}
          slotIndex={idx}
          date={date}
          jobs={detail?.slots[sm.key] ?? []}
          ghosts={(detail?.ghosts ?? []).filter((g) => g.slot === sm.key)}
          detail={detail}
          isLoading={isLoading}
          isError={isError}
          isFetching={isFetching}
          refetch={refetch}
          collapsed={searchActive ? false : !!collapsed[sm.key]}
          onToggleCollapse={() => toggleCollapse(sm.key)}
          expandedId={expandedId}
          setExpandedId={setExpandedId}
          addingSlot={addingSlot}
          setAddingSlot={setAddingSlot}
          setCreateModalSlot={setCreateModalSlot}
          setShowCreateModal={setShowCreateModal}
          needsYouFilter={needsYouFilter}
          handleSave={handleSave}
          setSendTarget={setSendTarget}
          setConfirmRevoke={setConfirmRevoke}
          invalidateDetailing={invalidateDetailing}
        />
      ))}

      {/* ── RETURN VEHICLES — today's completed returns ── */}
      {view === 'table' && detail && (
        <div id="ready-return-vehicles" className="scroll-mt-20">
          <ReturnVehiclesSection
            jobs={detail.returned ?? []}
            date={date}
            handleSave={handleSave}
            expandedId={expandedId}
            setExpandedId={setExpandedId}
            setSendTarget={setSendTarget}
            setConfirmRevoke={setConfirmRevoke}
            openSignal={readyReturnOpenSignal}
          />
        </div>
      )}

      {/* ── BACKLOG: WAIT LIST / RENTAL (inline above Breakdown Jobs) ── */}
      {view === 'table' && detail && (
        <BacklogRail
          returns={detail.slots.RETURNS ?? []}
          testDrive={detail.slots.TEST_DRIVE ?? []}
          cancelled={detail.cancelled ?? []}
          expandedId={expandedId}
          // Rail rows open the SAME panel as a slot row. The renderer lives
          // here because this page owns DetailingJob and the send/revoke/
          // dispatch modal state the panel drives.
          renderExpanded={(jobId) => {
            // DetailingJob carries no timeSlot, so the lane is whichever
            // array the row came out of.
            const hit = UNTIMED_RAIL_SLOTS.flatMap((key) =>
              (detail.slots[key] ?? []).map((job) => ({ job, key })),
            ).find((entry) => entry.job.id === jobId);
            if (!hit) return null;
            return (
              <JobDetailExpanded
                job={hit.job}
                date={date}
                slotKey={hit.key}
                slotLabel={SLOT_META.find((m) => m.key === hit.key)?.label ?? hit.key}
                handleSave={handleSave}
                setSendTarget={setSendTarget}
                setConfirmRevoke={setConfirmRevoke}
                onDispatch={setRailDispatchTarget}
              />
            );
          }}
          canReopen={canDo('reopen-cancelled')}
          reopeningId={reopeningId}
          onReopen={(id) => {
            const job = (detail.cancelled ?? []).find((c) => c.id === id);
            if (job) setReopenTarget(job);
          }}
          waitlist={(waitlistData?.data ?? []).map((w) => ({
            id: w.id,
            vehicleNumber: w.vehicleNumber,
            company: w.company,
            jobScope: w.jobScope,
            status: w.status,
            jobPic: w.jobPic,
            replacementVehicle: w.replacementVehicle,
            waitingSince: w.jobDate,
            replRejected: w.replRejected,
          }))}
          // Toggle, matching a slot row: a second click closes the panel.
          onJobClick={(id) => setExpandedId(expandedId === id ? null : id)}
          openSignal={backlogOpenSignal}
          onCancel={async (id) => {
            const job = (waitlistData?.data ?? []).find((w) => w.id === id);
            const label = job?.vehicleNumber || 'this job';
            if (!window.confirm(`Cancel ${label} and remove it from the Wait List?`)) return;
            try {
              const res = await fetch('/api/detailing', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id }),
              });
              const json = await res.json();
              if (!res.ok || !json.success) throw new Error(json.error || 'Cancel failed');
              toast.success(`${label} removed from Wait List`);
              queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
              queryClient.invalidateQueries({ queryKey: ['detailing'] });
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Cancel failed');
            }
          }}
          onPromote={(id) => {
            // Lookup in Wait List first, then across the untimed rail lanes.
            const waitlistJob = (waitlistData?.data ?? []).find((w) => w.id === id);
            if (waitlistJob) {
              setPromoteJob(waitlistJob);
              return;
            }
            const laneJob = UNTIMED_RAIL_SLOTS.flatMap((key) => detail.slots[key] ?? []).find(
              (j) => j.id === id,
            );
            if (laneJob) {
              setPromoteJob({
                id: laneJob.id,
                jobDate: date,
                jobPic: laneJob.jobPic,
                vehicleNumber: laneJob.vehicleNumber,
                vehicleModel: laneJob.vehicleModel,
                replacementVehicle: laneJob.replacementVehicle,
                company: laneJob.company,
                jobScope: laneJob.jobScope,
                status: laneJob.status,
                taskStatus: laneJob.taskStatus ?? '',
              });
            }
          }}
        />
      )}

      {railDispatchTarget && (
        <DispatchToMobileModal
          caseId={railDispatchTarget.jobId}
          dispatchPath={`/api/detailing/${railDispatchTarget.jobId}/dispatch`}
          vehicleNumber={railDispatchTarget.vehicleNumber}
          title="Dispatch Detailing Job"
          invalidateKeys={[['command-center'], ['detailing']]}
          onClose={() => setRailDispatchTarget(null)}
        />
      )}

      <ConfirmDialog
        open={reopenTarget !== null}
        onClose={() => setReopenTarget(null)}
        onConfirm={reopenCancelled}
        loading={reopeningId !== null}
        variant="info"
        title={`Reopen ${reopenTarget?.vehicleNumber || 'this job'}?`}
        description="The job returns to the Wait List as Pending, dated today, and its waiting time restarts. Promote it from there to put it back on a slot."
        confirmLabel="Reopen to Wait List"
      />

      {promoteJob && (() => {
        const capacityByDate: Record<string, Record<string, number>> = {};
        for (const [iso, source] of [
          [date, detail?.slots] as const,
          [tomorrowIso, tomorrowDetail?.data?.slots] as const,
        ]) {
          if (!source) continue;
          const remaining: Record<string, number> = {};
          for (const m of timedSlots) {
            const used = source[m.key]?.length ?? 0;
            remaining[m.key] = (m.maxSlots ?? 0) - used;
          }
          capacityByDate[iso] = remaining;
        }
        return (
          <PromoteModal
            vehicleNumber={promoteJob.vehicleNumber}
            currentDate={(promoteJob.jobDate ?? '').slice(0, 10)}
            capacityByDate={capacityByDate}
            // Capped timed slots first, then the uncapped rail lanes — those
            // carry no maxSlots, so the modal renders them as always-available
            // rather than computing a remaining count they don't have.
            slotMeta={[
              ...timedSlots.flatMap((m) =>
                m.maxSlots == null ? [] : [{ key: m.key, label: m.label, maxSlots: m.maxSlots }],
              ),
              ...EXTRA_BACKLOG_SLOT_META.map((m) => ({ key: m.key, label: m.label })),
            ]}
            onClose={() => setPromoteJob(null)}
            onConfirm={async (targetDate, targetSlot) => {
              try {
                const res = await fetch('/api/detailing', {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    id: promoteJob.id,
                    timeSlot: targetSlot,
                    jobDate: targetDate,
                  }),
                });
                if (!res.ok) {
                  const errJson = await res.json().catch(() => ({}));
                  throw new Error((errJson as { error?: string }).error || 'Promote failed');
                }
                const json = await res.json();
                if (!res.ok || !json.success) throw new Error(json.error || 'Promote failed');
                const label = SLOT_META.find((m) => m.key === targetSlot)?.label ?? targetSlot;
                toast.success(`Promoted to ${label} · ${targetDate}`);
                queryClient.invalidateQueries({ queryKey: ['detailing'] });
                queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
                setPromoteJob(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Promote failed');
              }
            }}
          />
        );
      })()}

      {sendTarget && (() => {
        const { job: sj, timeSlot: ts, scope, pairIndex, currentCcr } = sendTarget;
        const slotLabel = TIMED_SLOT_META.find((m) => m.key === ts)?.label ?? ts;
        return (
          <SendToRunnerModal
            jobId={sj.id}
            vehicleNumber={sj.vehicleNumber}
            defaultName={currentCcr || sj.pickUpBy || sj.jobPic}
            defaultPhone={sj.contactNumber}
            defaultTimeSlot={slotLabel}
            defaultAddress={sj.address}
            company={sj.company}
            jobScope={scope ?? sj.jobScope}
            onClose={() => setSendTarget(null)}
            onAssigned={(runnerName, runnerEmail) => {
              if (pairIndex == null) return;
              // Re-read the job from the live query cache — the modal can sit
              // open past a background refetch, and writing back from the
              // open-time snapshot would silently drop interim edits.
              const live = queryClient.getQueryData<DetailingResponse>(['detailing', date, picFilter, search]);
              const liveJob = live
                ? [...Object.values(live.data.slots).flat(), ...(live.data.returned ?? [])].find((x) => x.id === sj.id)
                : undefined;
              const pairs = normalizeWorkshopScopes((liveJob ?? sj).workshopScopes).map((p) => ({ ...p }));
              const base = pairs[pairIndex];
              if (!base) return;
              // Fresh assignment resets the pair's live state — a new CCR has
              // neither failed nor completed anything yet. History (failures)
              // is the only thing carried over.
              pairs[pairIndex] = {
                workshop: base.workshop,
                scope: base.scope,
                // Visit number stays with the pair — it moves to the front of
                // the array below, and mobile numbers `{jobRef}-NN` from this,
                // not from the position.
                ...(base.seq ? { seq: base.seq } : {}),
                ccr: runnerName,
                ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
                ...(base.failures?.length ? { failures: base.failures } : {}),
                // Visit dispatch stamp — feeds the scope progress panel.
                dispatchedAt: new Date().toISOString(),
              };
              const [assigned] = pairs.splice(pairIndex, 1);
              pairs.unshift(assigned);
              handleSave(sj.id, 'workshopScopes', JSON.stringify(pairs));
            }}
          />
        );
      })()}

      <RunnerRevokeModal
        state={confirmRevoke}
        revoking={revoking}
        onClose={() => setConfirmRevoke(null)}
        onConfirm={async () => {
          if (!confirmRevoke) return;
          const { job: rj, timeSlot: rts, mode } = confirmRevoke;
          setRevoking(true);
          try {
            const res = await fetch('/api/runner/revoke', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jobId: rj.id, mode }),
            });
            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              throw new Error((errJson as { error?: string }).error || 'Revoke failed');
            }
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.success) throw new Error(json.error || 'Revoke failed');
            await queryClient.invalidateQueries({ queryKey: ['runner-tokens', rj.id] });
            await queryClient.invalidateQueries({ queryKey: ['detailing'] });
            setConfirmRevoke(null);
            if (mode === 'REASSIGN') {
              setSendTarget({ job: rj, timeSlot: rts });
            }
          } catch (err) {
            console.error('[revoke]', err);
            alert(err instanceof Error ? err.message : 'Revoke failed');
          } finally {
            setRevoking(false);
          }
        }}
      />

      {/* ── BREAKDOWN JOBS SECTION ── */}
      {view === 'table' && (
        <div id="breakdown-jobs" className="scroll-mt-20">
          <BreakdownJobsSection
            collapsed={!!collapsed['BREAKDOWNS']}
            onToggle={() => toggleCollapse('BREAKDOWNS')}
            highlightVehicle={breakdownHighlight}
          />
        </div>
      )}

      {/* ── CREATE JOB MODAL ── */}
      {showCreateModal && (
        <CreateJobModal
          date={date}
          pics={detail?.pics ?? []}
          initialSlot={createModalSlot}
          onClose={() => { setShowCreateModal(false); setCreateModalSlot(undefined); }}
          onCreated={() => { setShowCreateModal(false); setCreateModalSlot(undefined); queryClient.invalidateQueries({ queryKey: ['detailing'] }); }}
        />
      )}
    </div>
  );
}

// useSearchParams requires a Suspense boundary when the route is prerendered.
export default function CommandCenterPage() {
  return (
    <Suspense fallback={null}>
      <CommandCenterPageInner />
    </Suspense>
  );
}
