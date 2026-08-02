'use client';

import { useMemo, useState } from 'react';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import { sgDateString, todaySg, fmtSgDateTime } from '@/lib/sgTime';
import { RENTAL_LANE_SLOT, RENTAL_STATE_LABEL, rentalStateOf } from '@/lib/rentalState';
import ListPager from './ListPager';

/**
 * BacklogRail — right-rail sidebar that pulls the untimed lanes out of the
 * slot list and treats them as distinct backlogs: Wait List, Open Rental,
 * Close Rental, Test Drive, then Cancelled.
 *
 * Wait List specifically grew unbounded (122+ items) so it carries extra
 * triage controls: search, age-bucket filters, sort, and a pinned
 * "Critical (7+ days)" group.
 *
 * Close Rental and Test Drive are plain cross-day lanes like Open Rental —
 * no appointment time, no capacity, promoted onto a timed slot when they get
 * scheduled. They are styled the same neutral gold as their live siblings;
 * the Breakdown red is reserved for actual breakdowns.
 *
 * Cancelled sits last: an inert archive of jobs taken off the board, kept
 * here only so a CCE can reopen one back onto the Wait List. It is styled
 * muted rather than red — nothing in it is urgent.
 */

interface BacklogJob {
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

/** A job taken off the board. Reopenable, but carries no live schedule. */
interface CancelledBacklogJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  /** The job's own remarks — the Cancel action stores no reason of its own. */
  remarks: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
}

type AgeBucket = 'fresh' | 'aging' | 'stale' | 'critical';

const AGE_BUCKET_META: Record<
  AgeBucket,
  { label: string; min: number; max: number; tone: string; pillTone: string }
> = {
  fresh:    { label: '0–1d',  min: 0,  max: 1,        tone: 'text-neutral-500',                pillTone: 'bg-neutral-100 text-neutral-600' },
  aging:    { label: '2–3d',  min: 2,  max: 3,        tone: 'text-sky-700',                    pillTone: 'bg-sky-100 text-sky-700' },
  stale:    { label: '4–7d',  min: 4,  max: 7,        tone: 'text-amber-700',                  pillTone: 'bg-amber-100 text-amber-800' },
  critical: { label: '7+d',   min: 8,  max: Infinity, tone: 'text-red-700',                    pillTone: 'bg-red-100 text-red-800' },
};

function daysWaiting(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const start = new Date(iso);
  if (isNaN(start.getTime())) return null;
  // Compare at day granularity, in SGT (this is a Singapore operation — the
  // server's local day would be off by one for the ~8 SGT morning hours it
  // still reads as the previous UTC day) so a job entered yesterday shows
  // "1d" reliably.
  const startMid = new Date(`${sgDateString(start)}T00:00:00Z`).getTime();
  const todayMid = new Date(`${todaySg()}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((todayMid - startMid) / 86_400_000));
}

/** Rows per page in every paged lane (Wait List, Close Rental, Test Drive,
 *  Cancelled). Open Rental stays unpaged — it is the lane a CCE scans whole. */
const PAGE_SIZE = 5;

/**
 * Clamped page window over a lane. The requested page is clamped rather than
 * trusted: a filter change or a background refetch can shrink the list under
 * the current page, and an empty page reads as "the lane is empty".
 */
function pageWindow<T>(items: readonly T[], page: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(page, 0), pageCount - 1);
  const start = current * PAGE_SIZE;
  const visible = items.slice(start, start + PAGE_SIZE);
  return { pageCount, current, start, visible };
}

function bucketFor(days: number | null): AgeBucket | null {
  if (days == null) return null;
  for (const key of Object.keys(AGE_BUCKET_META) as AgeBucket[]) {
    const m = AGE_BUCKET_META[key];
    if (days >= m.min && days <= m.max) return key;
  }
  return null;
}

export default function BacklogRail({
  returns,
  testDrive = [],
  waitlist,
  cancelled = [],
  onJobClick,
  onPromote,
  onCancel,
  onReopen,
  canReopen = true,
  reopeningId = null,
  openSignal = 0,
  expandedId = null,
  renderExpanded,
}: {
  /** The merged Open / Close Rental lane (time_slot = RETURNS). */
  returns: BacklogJob[];
  /** TEST_DRIVE lane — uncapped, cross-day, same treatment as the rental lane. */
  testDrive?: BacklogJob[];
  waitlist: BacklogJob[];
  /** Cancelled jobs for the board's date window — reopenable, never scheduled. */
  cancelled?: CancelledBacklogJob[];
  onJobClick?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
  /** Ask the planner to reopen a cancelled job (it owns the confirm + PATCH). */
  onReopen?: (jobId: string) => void;
  /** False greys the Reopen buttons; the server enforces regardless. */
  canReopen?: boolean;
  /** Job currently being reopened — its button shows the in-flight state. */
  reopeningId?: string | null;
  /** Bump to force both sections open (KPI card click on the planner). */
  openSignal?: number;
  /** Row currently expanded into the full job-detail panel. */
  expandedId?: string | null;
  /** Planner-supplied job-detail panel for the expanded row. Injected rather
   *  than built here so this shared component stays free of the planner's
   *  DetailingJob type and its modal wiring. */
  renderExpanded?: (jobId: string) => React.ReactNode;
}) {
  return (
    <aside
      className="space-y-3"
      aria-label="Backlog — Wait List, Open / Close Rental, Test Drive, Cancelled"
    >
      {/* Wait List — large, needs triage controls */}
      <WaitListSection
        jobs={waitlist}
        onJobClick={onJobClick}
        onPromote={onPromote}
        onCancel={onCancel}
        openSignal={openSignal}
      />

      {/* Open / Close Rental — one lane holding both. Each row's pill says
          which it is; assigning a replacement flips it Open → Close. */}
      <BacklogSection
        title="Open / Close Rental"
        subtitle="Assigning a replacement closes the rental"
        jobs={returns}
        empty="No rental jobs today"
        openSignal={openSignal}
        showRentalState
        expandedId={expandedId}
        renderExpanded={renderExpanded}
        renderAction={(job) => (
          <PromoteAction job={job} noun="rental job" onPromote={onPromote} />
        )}
        onJobClick={onJobClick}
      />

      {/* Test Drive — uncapped cross-day lane, same chrome as the rental lane */}
      <BacklogSection
        title="Test Drive"
        subtitle=""
        jobs={testDrive}
        empty="No test-drive jobs today"
        openSignal={openSignal}
        paged
        expandedId={expandedId}
        renderExpanded={renderExpanded}
        renderAction={(job) => (
          <PromoteAction job={job} noun="test-drive job" onPromote={onPromote} />
        )}
        onJobClick={onJobClick}
      />

      {/* Cancelled — inert archive; each row can be pulled back to the Wait List */}
      <CancelledSection
        jobs={cancelled}
        onJobClick={onJobClick}
        onReopen={onReopen}
        canReopen={canReopen}
        reopeningId={reopeningId}
        openSignal={openSignal}
      />
    </aside>
  );
}

/** Open Rental / Close Rental pill. State is derived from the job's
 *  replacement vehicle — see @/lib/rentalState for why there is no column. */
function RentalStatePill({ job }: { job: BacklogJob }) {
  const state = rentalStateOf({ timeSlot: RENTAL_LANE_SLOT, replacementVehicle: job.replacementVehicle });
  if (!state) return null;
  const closed = state === 'CLOSE_RENTAL';
  return (
    <span
      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label ${
        closed ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
      }`}
      title={
        closed
          ? `Close Rental — replacement ${job.replacementVehicle} is on this job`
          : 'Open Rental — no replacement assigned yet'
      }
    >
      {RENTAL_STATE_LABEL[state]}
    </span>
  );
}

/** Row action shared by the three uncapped lanes — puts the job on a timed
 *  slot via the planner's Promote modal. */
function PromoteAction({
  job,
  noun,
  onPromote,
}: {
  job: BacklogJob;
  /** What the row is, for the screen-reader label ("rental job"). */
  noun: string;
  onPromote?: (jobId: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPromote?.(job.id);
      }}
      className="interactive inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
      title="Promote to a slot"
      aria-label={`Promote ${job.vehicleNumber || noun} to a slot`}
    >
      <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-7 7l7-7 7 7" />
      </svg>
      Promote
    </button>
  );
}

// ── Cancelled section ──────────────────────────────────────
function CancelledSection({
  jobs,
  onJobClick,
  onReopen,
  canReopen,
  reopeningId,
  openSignal = 0,
}: {
  jobs: CancelledBacklogJob[];
  onJobClick?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopeningId: string | null;
  openSignal?: number;
}) {
  // Cancelled is an archive, not a queue — start collapsed so it never
  // competes with the live lanes above it.
  const [collapsed, setCollapsed] = useState(true);
  // Force-open on KPI card click (adjust-state-during-render + seen-guard).
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  const [page, setPage] = useState(0);
  const { pageCount, current, start, visible } = pageWindow(jobs, page);
  const panelId = 'backlog-panel-cancelled';

  return (
    <section id="backlog-cancelled" className="scroll-mt-20">
      {/* Neutral bottom rule instead of the gold accent the live lanes carry —
          cancelled work is inert, and a red treatment would read as urgent. */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-t-md border-b-[3px] border-neutral-300 px-4 py-2.5 text-left bg-[var(--color-band-bg)] text-[var(--color-band-fg)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg className={`size-4 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold tracking-tight leading-tight opacity-80">Cancelled</h3>
            <p className="text-xs leading-tight opacity-60">Reopen sends the job back to the Wait List</p>
          </div>
        </div>
        <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-bold tabular-nums">
          {jobs.length}
        </span>
      </button>

      {collapsed ? null : jobs.length === 0 ? (
        <div id={panelId} className="flex min-h-[72px] items-center justify-center rounded-b-xl border border-t-0 border-neutral-200 bg-white px-3">
          <p className="text-center text-xs italic text-neutral-400">No cancelled jobs in this window</p>
        </div>
      ) : (
        <div id={panelId} className="rounded-b-xl border border-t-0 border-neutral-200 bg-neutral-50/40">
          <ul className="divide-y divide-neutral-100">
            {visible.map((j) => (
              <CancelledJobRow
                key={j.id}
                job={j}
                onJobClick={onJobClick}
                onReopen={onReopen}
                canReopen={canReopen}
                reopening={reopeningId === j.id}
              />
            ))}
          </ul>
          <ListPager
            page={current}
            pageCount={pageCount}
            rangeStart={start + 1}
            rangeEnd={start + visible.length}
            total={jobs.length}
            onPage={setPage}
            label="cancelled jobs"
          />
        </div>
      )}
    </section>
  );
}

function CancelledJobRow({
  job,
  onJobClick,
  onReopen,
  canReopen,
  reopening,
}: {
  job: CancelledBacklogJob;
  onJobClick?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopening: boolean;
}) {
  const when = fmtSgDateTime(job.cancelledAt);
  const byLine = [job.cancelledBy ? `Cancelled by ${job.cancelledBy}` : 'Cancelled', when]
    .filter(Boolean)
    .join(' · ');

  return (
    <li>
      <div className="flex items-start gap-2 px-3 py-2">
        <div
          role="button"
          tabIndex={0}
          onClick={() => onJobClick?.(job.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onJobClick?.(job.id);
            }
          }}
          aria-label={`${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}, cancelled`}
          className="interactive min-w-0 flex-1 cursor-pointer text-left transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
        >
          <p className="truncate text-sm font-semibold text-neutral-600">
            {job.vehicleNumber || '—'}
          </p>
          <p className="truncate text-xs text-neutral-500">{job.company || '—'}</p>
          {job.jobScope && (
            <p className="mt-0.5 truncate text-xs text-neutral-400">{job.jobScope}</p>
          )}
          {byLine && (
            <p className="mt-0.5 truncate text-[11px] text-neutral-400" title={byLine}>
              {byLine}
            </p>
          )}
          {/* No cancellation reason is captured today — the job's own remarks
              are the only note a CCE may have left behind. */}
          {job.remarks && (
            <p className="mt-0.5 truncate text-[11px] italic text-neutral-400" title={job.remarks}>
              Remarks: {job.remarks}
            </p>
          )}
        </div>
        <div className="shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReopen?.(job.id);
            }}
            disabled={!canReopen || reopening}
            className="interactive inline-flex items-center gap-1 rounded-md border border-[var(--color-primary)] bg-white px-2 py-1 text-xs font-semibold text-[var(--color-primary-dark)] transition-colors hover:bg-[var(--color-primary)]/10 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-400 disabled:hover:bg-white"
            title={canReopen ? 'Reopen this job — it returns to the Wait List' : 'Not permitted for your role'}
            aria-label={`Reopen cancelled job ${job.vehicleNumber || ''} to the Wait List`}
          >
            <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992V4.356m-.001 4.992-3.181-3.183a8.25 8.25 0 0 0-13.803 3.7M2.985 14.652h4.992v4.992m-4.993-4.992 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7" />
            </svg>
            {reopening ? 'Reopening…' : 'Reopen'}
          </button>
        </div>
      </div>
    </li>
  );
}

// ── Wait List section with triage controls ─────────────────
type AgeFilter = 'all' | AgeBucket;
type SortKey = 'oldest' | 'newest' | 'company';

function WaitListSection({
  jobs,
  onJobClick,
  onPromote,
  onCancel,
  openSignal = 0,
}: {
  jobs: BacklogJob[];
  onJobClick?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
  openSignal?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  // Force-open on KPI card click (adjust-state-during-render + seen-guard).
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  const [search, setSearch] = useState('');
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const [sort, setSort] = useState<SortKey>('oldest');
  // Any triage change re-shuffles the list, so page 3 of the old result set is
  // meaningless — every control resets the pager.
  const [page, setPage] = useState(0);

  // Decorate each job with computed age + bucket once.
  const decorated = useMemo(
    () =>
      jobs.map((j) => {
        const days = daysWaiting(j.waitingSince);
        return { ...j, days, bucket: bucketFor(days) };
      }),
    [jobs],
  );

  // Bucket counts feed the filter chips.
  const counts = useMemo(() => {
    const c: Record<AgeFilter, number> = { all: decorated.length, fresh: 0, aging: 0, stale: 0, critical: 0 };
    for (const d of decorated) {
      if (d.bucket) c[d.bucket]++;
    }
    return c;
  }, [decorated]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return decorated.filter((j) => {
      if (ageFilter !== 'all' && j.bucket !== ageFilter) return false;
      if (!q) return true;
      const hay = `${j.vehicleNumber ?? ''} ${j.company ?? ''} ${j.jobScope ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [decorated, ageFilter, search]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      if (sort === 'company') {
        return (a.company ?? '').localeCompare(b.company ?? '');
      }
      const da = a.days ?? -1;
      const db = b.days ?? -1;
      return sort === 'oldest' ? db - da : da - db;
    });
    return arr;
  }, [filtered, sort]);

  // Page the filtered/sorted list first, then split the page — so the pinned
  // Critical group shows this page's critical jobs, and the counters below
  // stay consistent with the rows actually on screen.
  const { pageCount, current, start, visible } = pageWindow(sorted, page);

  // Pin critical jobs at top of the page when no specific filter is picked.
  const { critical, rest } = useMemo(() => {
    if (ageFilter !== 'all') return { critical: [] as typeof visible, rest: visible };
    const c: typeof visible = [];
    const r: typeof visible = [];
    for (const j of visible) {
      if (j.bucket === 'critical') c.push(j);
      else r.push(j);
    }
    return { critical: c, rest: r };
  }, [visible, ageFilter]);

  const panelId = 'backlog-panel-wait-list';
  const totalShown = sorted.length;

  return (
    <section id="backlog-wait-list" className="scroll-mt-20">
      {/* Header */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-t-md border-b-[3px] border-[var(--color-gb-gold)] px-4 py-2.5 text-left bg-[var(--color-band-bg)] text-[var(--color-band-fg)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg className={`size-4 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h3 className="font-display text-sm font-semibold tracking-tight leading-tight">Wait List</h3>
          {counts.critical > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-500/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white" title="Jobs waiting more than 7 days">
              {counts.critical} critical
            </span>
          )}
        </div>
        <span className="rounded-full px-2 py-0.5 text-xs font-bold tabular-nums bg-neutral-200">
          {totalShown}{totalShown !== jobs.length && <span className="opacity-70">/{jobs.length}</span>}
        </span>
      </button>

      {!collapsed && (
        <div
          id={panelId}
          className="rounded-b-xl border border-t-0 border-neutral-200 bg-white"
        >
          {/* Controls */}
          {jobs.length > 0 && (
            <div className="space-y-2 border-b border-neutral-100 bg-neutral-50/40 px-3 py-2">
              {/* Search */}
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                placeholder="Search vehicle, company, scope…"
                aria-label="Search wait list"
                className="h-7 w-full rounded-md border border-neutral-200 bg-white px-2 text-xs placeholder:text-neutral-400 focus:border-charcoal focus:outline-none"
              />

              {/* Age filter chips */}
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by age">
                {(['all', 'fresh', 'aging', 'stale', 'critical'] as AgeFilter[]).map((key) => {
                  const active = ageFilter === key;
                  const label = key === 'all' ? 'All' : AGE_BUCKET_META[key].label;
                  const count = counts[key];
                  const tone =
                    key === 'critical' && count > 0 && !active
                      ? 'border-red-200 text-red-700 bg-red-50/40'
                      : active
                      ? 'border-charcoal bg-charcoal text-white'
                      : 'border-neutral-200 text-neutral-600 bg-white';
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => { setAgeFilter(key); setPage(0); }}
                      className={`interactive inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${tone}`}
                      aria-pressed={active}
                    >
                      {label}
                      <span className={`rounded-full px-1 tabular-nums ${active ? 'bg-white/20' : 'bg-neutral-100'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Sort */}
              <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                <span className="uppercase tracking-wide">Sort:</span>
                <select
                  value={sort}
                  onChange={(e) => { setSort(e.target.value as SortKey); setPage(0); }}
                  aria-label="Sort wait list"
                  className="h-6 rounded-md border border-neutral-200 bg-white px-1.5 text-[11px] focus:border-charcoal focus:outline-none"
                >
                  <option value="oldest">Oldest first</option>
                  <option value="newest">Newest first</option>
                  <option value="company">Company A→Z</option>
                </select>
              </div>
            </div>
          )}

          {/* Body */}
          {jobs.length === 0 ? (
            <div className="flex min-h-[72px] items-center justify-center px-3">
              <p className="text-center text-xs italic text-neutral-400">Wait list is clear</p>
            </div>
          ) : sorted.length === 0 ? (
            <div className="flex min-h-[72px] items-center justify-center px-3">
              <p className="text-center text-xs italic text-neutral-400">
                No jobs match your filters
              </p>
            </div>
          ) : (
            <>
              {/* Critical pinned group */}
              {critical.length > 0 && (
                <CriticalGroup
                  jobs={critical}
                  onJobClick={onJobClick}
                  onPromote={onPromote}
                  onCancel={onCancel}
                />
              )}
              {rest.length > 0 && (
                <ul className="divide-y divide-neutral-100">
                  {rest.map((j) => (
                    <WaitJobRow
                      key={j.id}
                      job={j}
                      onJobClick={onJobClick}
                      onPromote={onPromote}
                      onCancel={onCancel}
                    />
                  ))}
                </ul>
              )}
              <ListPager
                page={current}
                pageCount={pageCount}
                rangeStart={start + 1}
                rangeEnd={start + visible.length}
                total={sorted.length}
                onPage={setPage}
                label="wait list"
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}

function CriticalGroup({
  jobs,
  onJobClick,
  onPromote,
  onCancel,
}: {
  jobs: Array<BacklogJob & { days: number | null; bucket: AgeBucket | null }>;
  onJobClick?: (id: string) => void;
  onPromote?: (id: string) => void;
  onCancel?: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-b border-red-100 bg-red-50/30">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="interactive flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left"
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-red-800">
          <svg className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          Critical · 7+ days
        </span>
        <span className="rounded-full bg-red-200 px-1.5 text-[10px] font-bold tabular-nums text-red-900">
          {jobs.length}
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-red-100/60">
          {jobs.map((j) => (
            <WaitJobRow
              key={j.id}
              job={j}
              onJobClick={onJobClick}
              onPromote={onPromote}
              onCancel={onCancel}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function WaitJobRow({
  job,
  onJobClick,
  onPromote,
  onCancel,
}: {
  job: BacklogJob & { days?: number | null; bucket?: AgeBucket | null };
  onJobClick?: (id: string) => void;
  onPromote?: (id: string) => void;
  onCancel?: (id: string) => void;
}) {
  const getFresh = useFreshRegistry();
  const days = job.days ?? null;
  const bucket = job.bucket ?? null;
  return (
    <li className={glowClass(getFresh('detailing', job.id))}>
      <div className="flex items-start gap-2 px-3 py-2">
        <div
          role="button"
          tabIndex={0}
          onClick={() => onJobClick?.(job.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onJobClick?.(job.id);
            }
          }}
          aria-label={`${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}${days != null ? `, waiting ${days} days` : ''}`}
          className="interactive min-w-0 flex-1 cursor-pointer text-left transition-colors hover:bg-neutral-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
        >
          <div className="flex items-center gap-1.5 min-w-0">
              <p className="truncate text-sm font-semibold text-charcoal">
                {job.vehicleNumber || '—'}
              </p>
              {bucket && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${AGE_BUCKET_META[bucket].pillTone}`}
                  title={`Waiting ${days} day${days === 1 ? '' : 's'}`}
                >
                  {days}d
                </span>
              )}
              {job.replRejected && (
                <span
                  className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label text-amber-700"
                  title="Customer rejected the replacement vehicle — re-plan this job"
                >
                  Repl. Rejected
                </span>
              )}
            </div>
            <p className="truncate text-xs text-neutral-500">
              {job.company || '—'}
            </p>
            {job.jobScope && (
              <p className="mt-0.5 truncate text-xs text-neutral-400">
                {job.jobScope}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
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
              <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-7 7l7-7 7 7" />
              </svg>
              Promote
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancel(job.id);
                }}
                className="interactive inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                title="Cancel and remove from wait list"
                aria-label={`Cancel ${job.vehicleNumber || 'job'} and remove from wait list`}
              >
                <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
                Cancel
              </button>
            )}
          </div>
      </div>
    </li>
  );
}

// ── Generic section (Open / Close Rental, Test Drive) ──
function BacklogSection({
  title,
  subtitle,
  jobs,
  empty,
  renderAction,
  onJobClick,
  openSignal = 0,
  paged = false,
  showRentalState = false,
  expandedId = null,
  renderExpanded,
}: {
  title: string;
  subtitle: string;
  jobs: BacklogJob[];
  empty: string;
  renderAction: (job: BacklogJob) => React.ReactNode;
  onJobClick?: (jobId: string) => void;
  openSignal?: number;
  /** Page the lane 5 at a time, like Wait List and Cancelled. */
  paged?: boolean;
  /** Show the Open Rental / Close Rental pill on each row. */
  showRentalState?: boolean;
  expandedId?: string | null;
  renderExpanded?: (jobId: string) => React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  // Force-open on KPI card click (adjust-state-during-render + seen-guard).
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  const [page, setPage] = useState(0);
  const { pageCount, current, start, visible } = pageWindow(jobs, page);
  const rows = paged ? visible : jobs;
  const slug = title.toLowerCase().replace(/\s+/g, '-');
  const panelId = `backlog-panel-${slug}`;
  const getFresh = useFreshRegistry();

  return (
    <section id={`backlog-${slug}`} className="scroll-mt-20">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-t-md border-b-[3px] border-[var(--color-gb-gold)] px-4 py-2.5 text-left bg-[var(--color-band-bg)] text-[var(--color-band-fg)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg className={`size-4 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold tracking-tight leading-tight">{title}</h3>
            {subtitle && <p className="text-xs leading-tight opacity-80">{subtitle}</p>}
          </div>
        </div>
        <span className="rounded-full px-2 py-0.5 text-xs font-bold tabular-nums bg-neutral-200">
          {jobs.length}
        </span>
      </button>

      {collapsed ? null : jobs.length === 0 ? (
        <div id={panelId} className="flex min-h-[72px] items-center justify-center rounded-b-xl border border-t-0 border-neutral-200 bg-white px-3">
          <p className="text-center text-xs italic text-neutral-400">{empty}</p>
        </div>
      ) : (
        <div id={panelId} className="rounded-b-xl border border-t-0 border-neutral-200 bg-white">
          <ul className="divide-y divide-neutral-100">
            {rows.map((j) => {
              const isExpanded = expandedId === j.id;
              return (
              <li key={j.id} className={glowClass(getFresh('detailing', j.id))}>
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
                  className={`interactive w-full cursor-pointer px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/70'}`}
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {renderExpanded && (
                          <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                          </svg>
                        )}
                        <p className="truncate text-sm font-semibold text-charcoal">
                          {j.vehicleNumber || '—'}
                        </p>
                        {showRentalState && <RentalStatePill job={j} />}
                      </div>
                      <p className="truncate text-xs text-neutral-500">
                        {j.company || '—'}
                      </p>
                      {j.jobScope && (
                        <p className="mt-0.5 truncate text-xs text-neutral-400">
                          {j.jobScope}
                        </p>
                      )}
                    </div>
                    {/* react-doctor-disable-next-line react-doctor/no-render-in-render -- renderAction is a render-prop passed in by the parent; pattern intentionally externalizes per-row action UI so each call site picks its own action set */}
                    <div className="shrink-0">{renderAction(j)}</div>
                  </div>
                </div>
                {/* Expanded job detail — the SAME panel the slot-table rows open,
                    injected by the planner so this file stays type-agnostic. */}
                {/* react-doctor-disable-next-line react-doctor/no-render-in-render -- renderExpanded is a render-prop supplied by the planner page, which owns the DetailingJob type and the dispatch/send modal state; called for the single expanded row only */}
                {isExpanded && renderExpanded && <div>{renderExpanded(j.id)}</div>}
              </li>
              );
            })}
          </ul>
          {paged && (
            <ListPager
              page={current}
              pageCount={pageCount}
              rangeStart={start + 1}
              rangeEnd={start + visible.length}
              total={jobs.length}
              onPage={setPage}
              label={title.toLowerCase()}
            />
          )}
        </div>
      )}
    </section>
  );
}
