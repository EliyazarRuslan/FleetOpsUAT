'use client';

import { useState, useSyncExternalStore, Suspense } from 'react';
import { toast } from '@/components/ui/Toast';
import { useQueryClient } from '@tanstack/react-query';
import SaveBar from '@/components/ui/SaveBar';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import TableViewManager from '@/components/table-views/TableViewManager';
import NeedsYouStrip from '@/components/command-center/NeedsYouStrip';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import SlaBreachBanner from '@/components/dashboard/SlaBreachBanner';
import JobExpandModal, { type JobExpandData } from '@/components/command-center/JobExpandModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

import type { CancelledJob, DetailingResponse, PlannerView, SendTarget, WaitlistJob } from './_lib/types';
import { isPlannerView } from './_lib/types';
import { TIMED_SLOT_META } from './_lib/constants';
import { useSlotCapacities } from './_lib/useSlotCapacities';
import { useDateDeepLink } from './_lib/useDateDeepLink';
import { useJobDeepLink } from './_lib/useJobDeepLink';
import { useDetailingBoard } from './_lib/useDetailingBoard';
import { useBoardSideData } from './_lib/useBoardSideData';
import { useSearchAutoExpand } from './_lib/useSearchAutoExpand';
import { useSlotTableViews } from './_lib/useSlotTableViews';
import SlotColumnsToggle from './_components/slotTable/SlotColumnsToggle';
import PlannerHeader, { PlannerFilters } from './_components/PlannerHeader';
import SummaryStrip from './_components/SummaryStrip';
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
import JobDetailPanel from './_components/JobDetailPanel';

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
  const timedSlots = TIMED_SLOT_META.map((m) => ({ ...m, maxSlots: slotCapacities?.[m.key] ?? m.maxSlots }));
  // TODO: refactor to useReducer (large dashboard with mixed modal/view/filter/dnd concerns)
  const [promoteJob, setPromoteJob] = useState<WaitlistJob | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);
  const [expandedKanbanJob, setExpandedKanbanJob] = useState<JobExpandData | null>(null);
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
  const { waitlist, breakdowns, tomorrowIso, tomorrowBoard } = useBoardSideData();

  // Saved views for the Table view: columns/order/widths and the PIC filter
  // are page-level; each slot panel keeps its own session sort.
  const slotViews = useSlotTableViews({
    permissions: detailingPermissions,
    enabled: view === 'table',
    picFilter,
    setPicFilter,
  });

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

  // Active search must actually SHOW its hits: force slot panels open
  // (ignoring the user's collapse state) and, when exactly one job matches,
  // auto-expand its detail row.
  const searchActive = useSearchAutoExpand(search, detail, setExpandedId);
  const panelCollapsed = (key: string) => (searchActive ? false : !!collapsed[key]);
  const invalidateDetailing = () => queryClient.invalidateQueries({ queryKey: ['detailing'] });
  const toggleCollapse = (key: string) => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  // KPI card clicks → jump to the matching section (table view only renders
  // them): switch view, force the section open, then smooth-scroll to it.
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
  // Total Jobs → top of the job list (first slot panel), all slots open.
  const jumpToTotal = () =>
    jumpToSection(`slot-section-${TIMED_SLOT_META[0].key}`, () => setCollapsed({}));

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

  // ?job=<id> from the top-bar search: open it on this board, or — when it
  // isn't on a board lane — in the "Opened from search" panel below.
  const { offBoardJobId, dismiss: dismissOffBoardJob } = useJobDeepLink({
    detail, isFetching, date, onBoardHit: goToGlobalHit,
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
    <div className="page-container-fluid space-y-4 animate-fade-in">
      <div className="space-y-4">
        <PlannerHeader
          date={date}
          setDate={setDate}
          onAddJob={() => openCreateModal(undefined)}
          canCreate={canCreate}
        />

        {summary && (
          <SummaryStrip
            summary={summary}
            detail={detail}
            waitlistCount={waitlist.length}
            breakdownCount={breakdowns.length}
            readyReturnCount={returned.length}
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

      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
      <SlaBreachBanner />

      <div className="planner-workspace card space-y-4">
      {/* ── SEARCH BAR + INLINE STATUS ── */}
      <SearchToolbar
        search={search}
        onSearchChange={setSearch}
        load={{ isLoading, isError, isFetching, hasDetail: Boolean(detail), refetch }}
        canExport={canDo('export')}
        searchActive={searchActive}
        date={date}
        onGlobalHit={goToGlobalHit}
        filters={(
          <PlannerFilters
            pics={pics}
            picFilter={picFilter}
            setPicFilter={setPicFilter}
            view={view}
            setView={setViewPersist}
            tableControls={view === 'table' && (
              <>
                <SlotColumnsToggle views={slotViews.views} />
                <TableViewManager views={slotViews.views} label="Command Center table" defaultSort={slotViews.defaultSort} />
              </>
            )}
          />
        )}
      />
      {detail && <NeedsYouStrip slots={detail.slots} activeFilter={needsYouFilter} onFilter={setNeedsYouFilter} />}

      {offBoardJobId && (
        <section aria-labelledby="opened-from-search-heading" className="overflow-hidden rounded-lg border border-warm-border bg-surface-raised">
          <div className="flex items-center justify-between gap-3 border-b border-warm-border px-4 py-2">
            <h2 id="opened-from-search-heading" className="label-eyebrow text-3xs text-neutral-500">Opened from search</h2>
            <button
              type="button"
              onClick={dismissOffBoardJob}
              className="interactive rounded-sm px-2 py-1 text-xs font-semibold text-ink hover:bg-[var(--color-muted-bg)]"
            >
              Close
            </button>
          </div>
          <JobDetailPanel key={offBoardJobId} jobId={offBoardJobId} handleSave={handleSave} setSendTarget={setSendTarget} />
        </section>
      )}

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
          waitlist={waitlist}
          breakdowns={breakdowns as Parameters<typeof KanbanView>[0]['breakdowns']}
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
      {view === 'table' && (
        <>
          {timedSlots.map((sm, idx) => (
            <SlotTablePanel
              key={sm.key}
              slot={sm}
              slotIndex={idx}
              date={date}
              jobs={laneJobs(detail, sm.key)}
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
              sort={slotViews.panelSort(sm.key)}
              onSort={slotViews.sortPanel(sm.key)}
              tableViews={slotViews.views}
            />
          ))}

          {/* ── RETURN VEHICLES — today's completed returns ── */}
          {detail && (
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
          )}

          {/* ── BACKLOG: WAIT LIST / RENTAL (inline above Breakdown Jobs) ── */}
          <BacklogRailSection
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

          {/* ── BREAKDOWN JOBS — same slot-table UI as the timed lanes. Open
              breakdown jobs are cross-day (they stay on every board from their
              job_date until completed/cancelled), and their expanded panel's
              assign flow reads SRT + dispatches the Recovery mobile app. ── */}
          <div id="breakdown-jobs" className="scroll-mt-20">
            <SlotTablePanel
              slot={{ key: 'BREAKDOWN', label: 'Breakdown Jobs' }}
              slotIndex={timedSlots.length}
              date={date}
              jobs={laneJobs(detail, 'BREAKDOWN')}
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
              sort={slotViews.panelSort('BREAKDOWN')}
              onSort={slotViews.sortPanel('BREAKDOWN')}
              tableViews={slotViews.views}
            />
          </div>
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

      {/* ── CREATE JOB MODAL ── */}
      {showCreateModal && (
        <CreateJobModal
          date={date}
          pics={pics}
          initialSlot={createModalSlot}
          onClose={closeCreateModal}
          onCreated={() => { closeCreateModal(); queryClient.invalidateQueries({ queryKey: ['detailing'] }); }}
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
