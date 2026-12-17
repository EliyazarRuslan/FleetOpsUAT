'use client';

import { useState, useSyncExternalStore, Suspense } from 'react';
import { toast } from '@/components/ui/Toast';
import { useQueryClient } from '@tanstack/react-query';
import SaveBar from '@/components/ui/SaveBar';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import NeedsYouStrip from '@/components/command-center/NeedsYouStrip';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import SlaBreachBanner from '@/components/dashboard/SlaBreachBanner';
import JobExpandModal, { type JobExpandData } from '@/components/command-center/JobExpandModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Page from '@/components/ui/Page';
import { preferredScrollBehavior } from '@/lib/a11y';

import type { CancelledJob, DetailingJob, DetailingResponse, PlannerView, SendTarget, WaitlistJob } from './_lib/types';
import { isPlannerView } from './_lib/types';
import { TIMED_SLOT_META } from './_lib/constants';
import { slotBooked, withCapacities } from './_lib/boardCounts';
import { useSlotCapacities } from './_lib/useSlotCapacities';
import { useDateDeepLink } from './_lib/useDateDeepLink';
import { useDetailingBoard } from './_lib/useDetailingBoard';
import { useBoardSideData } from './_lib/useBoardSideData';
import { useSearchAutoExpand } from './_lib/useSearchAutoExpand';
import { useKpiFocus } from './_lib/useKpiFocus';
import { useJobDeepLink } from './_lib/useJobDeepLink';
import { findBoardJob } from './_lib/findBoardJob';
import PlannerHeader from './_components/PlannerHeader';
import SummaryStrip from './_components/SummaryStrip';
import EarlyJobsSection from './_components/early-jobs/EarlyJobsSection';
import { isBoardResponse } from './_lib/laneReorderCache';
import { withStagedField } from './_lib/stagedJobField';
import SlotTablePanel from './_components/SlotTablePanel';
import RosterTodayButton from '@/components/command-center/RosterTodayButton';
import KanbanView from './_components/KanbanView';
import CalendarView from './_components/CalendarView';
import ReturnVehiclesSection from './_components/ReturnVehiclesSection';
import SearchToolbar from './_components/SearchToolbar';
import BacklogRailSection from './_components/BacklogRailSection';
import PromoteJobModal from './_components/PromoteJobModal';
import BoardSendToRunnerModal from './_components/BoardSendToRunnerModal';
import CreateJobModal from './_components/CreateJobModal';
import EditJobModal from './_components/EditJobModal';
import ShowWhen from './_components/ShowWhen';
import OffBoardJobPanel from './_components/OffBoardJobPanel';
import BackToBackOpenList from './_components/BackToBackOpenList';
import { useBackToBackBoard } from './_lib/useBackToBack';
import TableViewManager from '@/components/table-views/TableViewManager';
import { useSlotTableViews } from './_lib/useSlotTableViews';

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

/** Jobs sitting in one lane of the board — none until the first fetch lands. */
function laneJobs(detail: DetailingResponse['data'] | undefined, key: string) {
  return detail?.slots[key] ?? [];
}

function reopenTitle(target: CancelledJob | null): string {
  return `Reopen ${target?.vehicleNumber || 'this job'}?`;
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- dashboard orchestrator coordinating kanban/table/breakdown sections; sub-components already extracted, parent holds modal targets
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- the useStates are independent modal target slots (promote, send, revoke, reopen, etc.); each modal owns its own data shape
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
function CommandCenterPageInner() {
  const queryClient = useQueryClient();
  const detailingPermissions = useModulePermissions('detailing');
  const { canCreate, canDo } = detailingPermissions;
  // Capacities as Traffic has them set; the SLOT_META numbers are the fallback
  // until the first fetch lands.
  const slotCapacities = useSlotCapacities();
  // One capacity source for every view (Board, Table, KPI, Promote).
  const timedSlots = withCapacities(TIMED_SLOT_META, slotCapacities);
  // TODO: refactor to useReducer (large dashboard with mixed modal/view/filter/dnd concerns)
  const [promoteJob, setPromoteJob] = useState<WaitlistJob | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);
  const [expandedKanbanJob, setExpandedKanbanJob] = useState<JobExpandData | null>(null);
  // Board tile "Edit job" → the same Edit job modal the table rows open.
  const [boardEditJob, setBoardEditJob] = useState<DetailingJob | null>(null);
  // Saved view lives in localStorage, read via useSyncExternalStore so the
  // server (and first client render) always shows 'table' — no hydration
  // mismatch — then flips to the stored view once hydrated.
  const view = useSyncExternalStore(subscribeView, getViewSnapshot, getServerViewSnapshot);
  // Board date, following the ?date= deep link.
  const { date, setDate } = useDateDeepLink();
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

  const { isLoading, isError, isFetching, refetch, detail, summary, pics, returned } =
    useDetailingBoard(date, picFilter, search);
  // Saved table views: columns, order, widths and the Job PIC filter, shared
  // by every slot panel; the run order and per-panel sort stay out of views.
  const slotViews = useSlotTableViews({ permissions: detailingPermissions, enabled: view === 'table', picFilter, setPicFilter });
  const { waitlist, breakdowns, tomorrowIso, tomorrowBoard } = useBoardSideData();
  // OPEN Back-To-Backs (replacement still owed) — the Needs-you chip counts
  // them from the ledger, whatever their B job's status, and the chip's
  // filter marks their source / B jobs on the board.
  const backToBack = useBackToBackBoard();

  // ── Staged inline edits ──────────────────────────────────
  // Buffer field edits locally (shown optimistically) and persist on Save.
  const { stage: handleSave, save, discard, isDirty, count, saving, error } = useStagedEdits({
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
      // Every ['detailing', …] entry reaches this updater; only boards change.
      if (!isBoardResponse(old)) return old;
      const data = old;
      const newSlots = { ...data.data.slots };
      for (const slotKey of Object.keys(newSlots)) {
        newSlots[slotKey] = newSlots[slotKey].map((j) =>
          j.id === id ? withStagedField(j, field, value) : j,
        );
      }
      const newReturned = (data.data.returned ?? []).map((j) =>
        j.id === id ? withStagedField(j, field, value) : j,
      );
      return { ...data, data: { ...data.data, slots: newSlots, returned: newReturned } };
    },
  });

  useUnsavedGuard(isDirty);

  // Active search must actually SHOW its hits: force slot panels open
  // (ignoring the user's collapse state) and, when exactly one job matches,
  // auto-expand its detail row.
  const searchActive = useSearchAutoExpand(search, detail, setExpandedId);
  const panelCollapsed = (key: string) => (searchActive ? false : !!collapsed[key]);
  const invalidateDetailing = () => queryClient.invalidateQueries({ queryKey: ['detailing'] });
  const toggleCollapse = (key: string) => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  // KPI tile clicks → jump to the matching section (table view only renders
  // them): switch view, force the section open, then scroll to it.
  const [readyReturnOpenSignal, setReadyReturnOpenSignal] = useState(0);
  const [backlogOpenSignal, setBacklogOpenSignal] = useState(0);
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
      container.scrollTo({ top: Math.max(0, top), behavior: preferredScrollBehavior() });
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
  // Total Jobs → top of the job list (first slot panel), all slots open.
  const jumpToTotal = () =>
    jumpToSection(`slot-section-${TIMED_SLOT_META[0].key}`, () => setCollapsed({}));

  // KPI tiles filter the table view to their section (pressed while
  // selected); a second click or "Total jobs" shows everything again.
  const kpi = useKpiFocus(timedSlots.map((sm) => sm.key));
  const KPI_JUMPS: Record<string, () => void> = {
    'ready-return': jumpToReadyReturn,
    waitlist: jumpToWaitlist,
    'open-rental': jumpToOpenRental,
    breakdown: jumpToBreakdowns,
  };
  const onKpiTile = (key: string) => {
    const next = kpi.toggle(key);
    if (!next) return jumpToTotal();
    (KPI_JUMPS[next] ?? (() => jumpToSlot(next)))();
  };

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

  // A cross-day search hit was picked — jump the board to that date and row.
  const goToGlobalHit = (hit: { id: string; jobDate: string; timeSlot: string | null }) => {
    setDate(hit.jobDate);
    setSearch('');
    if (hit.timeSlot === 'BREAKDOWN') {
      // Breakdown-lane jobs render in their own slot table below
      // the timed lanes — expand the row and scroll the panel in.
      jumpToBreakdowns();
    }
    setExpandedId(hit.id);
    // The expanded row only exists on the table — land the CCE there.
    if (view !== 'table') setViewPersist('table');
  };

  // ?job=<id> (SLA banner, top-bar search): open the row and the sections
  // that may hold it (Wait List, Ready to Return) on the table view; once the
  // board settles, jump to its lane, or show a job that is not on the board in
  // the "Opened from search" panel below.
  const { offBoardJobId, dismiss: dismissOffBoardJob } = useJobDeepLink({
    openJob: (id) => {
      setExpandedId(id);
      setBacklogOpenSignal((n) => n + 1);
      setReadyReturnOpenSignal((n) => n + 1);
    },
    showTable: () => setViewPersist('table'),
    detail,
    isFetching,
    date,
    onBoardHit: goToGlobalHit,
  });

  const openCreateModal = (slot: string | undefined) => {
    setCreateModalSlot(slot);
    setShowCreateModal(true);
  };
  const closeCreateModal = () => {
    setShowCreateModal(false);
    setCreateModalSlot(undefined);
  };

  return (
    <Page layout="flat">
      <PlannerHeader
        date={date}
        setDate={setDate}
        pics={pics}
        picFilter={picFilter}
        setPicFilter={setPicFilter}
        view={view}
        setView={setViewPersist}
        onAddJob={() => openCreateModal(undefined)}
        canCreate={canCreate}
        isSaving={saving}
        dayTotal={summary?.total}
      />

      {summary && (
        <SummaryStrip
          summary={summary}
          detail={detail}
          timedSlots={timedSlots}
          waitlistCount={waitlist.length}
          breakdownCount={breakdowns.length}
          readyReturnCount={returned.length}
          selected={kpi.focus}
          onTileClick={onKpiTile}
        />
      )}

      {detail && (
        <NeedsYouStrip
          slots={detail.slots}
          activeFilter={needsYouFilter}
          onFilter={setNeedsYouFilter}
          backToBackOpen={backToBack.open.length}
        />
      )}
      <ShowWhen when={needsYouFilter === 'back-to-back'}>
        {/* Opening a job clears the filter, or Ready to Return (where R's job sits) stays hidden. */}
        <BackToBackOpenList rows={backToBack.open} onOpenJob={() => setNeedsYouFilter(null)} />
      </ShowWhen>

      {/* Traffic: today's Early Jobs (Job Time up to 09:15) — Depart verdicts, restore / untag / re-tag the $25. */}
      <EarlyJobsSection date={date} canDecide={canDo('authorize-early-start')} />

      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
      <SlaBreachBanner />

      <div data-view={view} className="planner-workspace cc-workspace">
      {/* ── SEARCH BAR + INLINE STATUS ── */}
      <SearchToolbar
        tableView={view === 'table'}
        filters={<TableViewManager views={slotViews.views} label="Command Center table" />}
        caption="Click a row for full job details"
        search={search}
        onSearchChange={setSearch}
        load={{ isLoading, isError, isFetching, hasDetail: Boolean(detail), refetch }}
        canExport={canDo('export')}
        searchActive={searchActive}
        date={date}
        picFilter={picFilter}
        dayTotal={summary?.total}
        onGlobalHit={goToGlobalHit}
      />
      <OffBoardJobPanel jobId={offBoardJobId} onClose={dismissOffBoardJob} handleSave={handleSave} setSendTarget={setSendTarget} />

      {/* ── CALENDAR VIEW — month at a glance; picking a day opens its board ── */}
      {view === 'calendar' && (
        <CalendarView
          selectedDate={date}
          onPickDate={(iso, v) => { setDate(iso); setViewPersist(v); }}
        />
      )}

      {/* ── KANBAN VIEW ── */}
      {view === 'kanban' && detail && (
        <KanbanView
          detail={detail}
          timedSlots={timedSlots}
          date={date}
          waitlist={waitlist}
          breakdowns={breakdowns}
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
            const job = findBoardJob(detail, id);
            if (job) { setBoardEditJob(job); return; }
            // Not on today's board payload (e.g. a backlog card) — fall back
            // to the table row's detail panel.
            setExpandedId(id);
            setViewPersist('table');
          }}
        />
      )}

      {/* ── TABLE / LIST VIEW ── */}
      {view === 'table' && (
        <>
          {timedSlots.filter((sm) => kpi.visible(sm.key)).map((sm, idx) => (
            <SlotTablePanel
              layout={slotViews.layout}
              key={sm.key}
              slot={sm}
              slotIndex={idx}
              date={date}
              jobs={backToBack.markLane(laneJobs(detail, sm.key))}
              booked={slotBooked(detail?.slotBooked, sm.key, laneJobs(detail, sm.key).length)}
              ghosts={(detail?.ghosts ?? []).filter((g) => g.slot === sm.key)}
              detail={detail}
              isLoading={isLoading}
              isError={isError}
              isFetching={isFetching}
              refetch={refetch}
              collapsed={panelCollapsed(sm.key)}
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
              invalidateDetailing={invalidateDetailing}
              canAdd={canCreate}
            />
          ))}

          {/* ── RETURN VEHICLES — today's completed returns ── */}
          <ShowWhen when={Boolean(detail) && kpi.visible('ready-return') && !needsYouFilter}>
            <div id="ready-return-vehicles" className="scroll-mt-20">
              <ReturnVehiclesSection
                jobs={returned}
                date={date}
                handleSave={handleSave}
                expandedId={expandedId}
                setExpandedId={setExpandedId}
                setSendTarget={setSendTarget}
                openSignal={readyReturnOpenSignal}
              />
            </div>
          </ShowWhen>

          {/* ── BACKLOG: WAIT LIST / RENTAL (inline above Breakdown Jobs) ── */}
          <ShowWhen when={kpi.visible('backlog')}>
          <BacklogRailSection
            picFilter={picFilter}
            search={search}
            detail={detail}
            date={date}
            waitlist={waitlist}
            expandedId={expandedId}
            setExpandedId={setExpandedId}
            handleSave={handleSave}
            setSendTarget={setSendTarget}
            canReopen={canDo('reopen-cancelled')}
            reopeningId={reopeningId}
            onReopen={setReopenTarget}
            openSignal={backlogOpenSignal}
            onPromote={setPromoteJob}
          />
          </ShowWhen>

          {/* ── BREAKDOWN JOBS — same slot-table UI as the timed lanes. Open
              breakdown jobs are cross-day (they stay on every board from their
              job_date until completed/cancelled), and their expanded panel's
              assign flow reads SRT + dispatches the Recovery mobile app. ── */}
          <ShowWhen when={kpi.visible('breakdown')}>
          <div id="breakdown-jobs" className="scroll-mt-20">
            <SlotTablePanel
              layout={slotViews.layout}
              slot={{ key: 'BREAKDOWN', label: 'Breakdown jobs' }}
              slotIndex={timedSlots.length}
              date={date}
              jobs={backToBack.markLane(laneJobs(detail, 'BREAKDOWN'))}
              ghosts={[]}
              detail={detail}
              isLoading={isLoading}
              isError={isError}
              isFetching={isFetching}
              refetch={refetch}
              collapsed={panelCollapsed('BREAKDOWNS')}
              onToggleCollapse={() => toggleCollapse('BREAKDOWNS')}
              expandedId={expandedId}
              setExpandedId={setExpandedId}
              addingSlot={addingSlot}
              setAddingSlot={setAddingSlot}
              setCreateModalSlot={setCreateModalSlot}
              setShowCreateModal={setShowCreateModal}
              needsYouFilter={needsYouFilter}
              handleSave={handleSave}
              setSendTarget={setSendTarget}
              invalidateDetailing={invalidateDetailing}
              headerAction={<RosterTodayButton />}
              listFiltered={Boolean(picFilter || search)}
            />
          </div>
          </ShowWhen>
        </>
      )}

      </div>

      <ConfirmDialog
        open={reopenTarget !== null}
        onClose={() => setReopenTarget(null)}
        onConfirm={reopenCancelled}
        loading={reopeningId !== null}
        variant="info"
        title={reopenTitle(reopenTarget)}
        description="The job returns to the Wait List as Pending, dated today, and its waiting time restarts. Promote it from there to put it back on a slot."
        confirmLabel="Reopen to Wait List"
      />

      {promoteJob && (
        <PromoteJobModal
          job={promoteJob}
          date={date}
          todayBoard={detail}
          tomorrowIso={tomorrowIso}
          tomorrowBoard={tomorrowBoard}
          timedSlots={timedSlots}
          canOverrideCutoff={canDo('promote-past-cutoff')}
          onClose={() => setPromoteJob(null)}
        />
      )}

      {sendTarget && (
        <BoardSendToRunnerModal
          target={sendTarget}
          date={date}
          picFilter={picFilter}
          search={search}
          handleSave={handleSave}
          onClose={() => setSendTarget(null)}
        />
      )}

      {boardEditJob && (
        <EditJobModal job={boardEditJob} onClose={() => setBoardEditJob(null)} onSaved={invalidateDetailing} />
      )}

      {/* ── CREATE JOB MODAL ── */}
      {showCreateModal && (
        <CreateJobModal
          date={date}
          pics={pics}
          initialSlot={createModalSlot}
          layout="flat"
          onClose={closeCreateModal}
          onCreated={() => { closeCreateModal(); queryClient.invalidateQueries({ queryKey: ['detailing'] }); }}
        />
      )}
    </Page>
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
