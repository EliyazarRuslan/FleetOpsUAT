'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import {
  dropoffTimeOf, formatJobDate, formatTimeRange, jobCodeOf, LIMOUSINE_STATUS_LABEL, parseLimousineNotes, pickupTimeOf,
  tripLinesOf, type LimousineJobStatus,
} from '@/lib/limousineTrip';
import { MAX_REPEAT_DATES } from '@/lib/limousineRepeat';
import { filterJobRows, type JobRow } from '../_lib/jobList';
import { planRepeatCharges } from '../_lib/repeatPricing';
import type { LimousineFare } from '@/lib/limousinePricing';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './JobListControls';

export interface RepeatSourceJob {
  id: string; customer_name: string; customer_code: string; start_date: string; end_date: string; status: string; notes: string | null; created_at: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const STATUS_TONE: Record<LimousineJobStatus, 'warning' | 'info' | 'success'> = { UNASSIGNED: 'warning', ASSIGNED: 'info', COMPLETED: 'success' };
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayYmd = () => { const n = new Date(); return ymd(n.getFullYear(), n.getMonth(), n.getDate()); };

/** The month's days in Monday-first weeks; null pads the first week. */
function monthCells(year: number, month: number): (string | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => ymd(year, month, i + 1))];
}

/** Inline calendar — click a date to toggle it, or press and drag across dates to
 *  select them all (starting on a selected date drags to deselect). Past dates are off. */
function MultiDateCalendar({ value, onChange, markDate }: { value: readonly string[]; onChange: (next: string[]) => void; markDate?: string }) {
  const today = todayYmd();
  const [view, setView] = useState(() => { const [y, m] = today.split('-').map(Number); return { year: y, month: m - 1 }; });
  const selected = new Set(value);
  const shift = (by: number) => { const d = new Date(view.year, view.month + by, 1); setView({ year: d.getFullYear(), month: d.getMonth() }); };
  const full = value.length >= MAX_REPEAT_DATES;
  // The dates as of the last change — a drag applies several before React re-renders.
  const latest = useRef(value);
  useEffect(() => { latest.current = value; }, [value]);
  // An active drag: adding or removing.
  const drag = useRef<'add' | 'remove' | null>(null);

  function apply(day: string, mode: 'add' | 'remove') {
    const current = latest.current;
    const has = current.includes(day);
    if (mode === 'add' ? has || current.length >= MAX_REPEAT_DATES : !has) return;
    const next = mode === 'add' ? [...current, day].sort() : current.filter((d) => d !== day);
    latest.current = next;
    onChange(next);
  }
  // A drag ends wherever the pointer is released.
  useEffect(() => {
    const end = () => { drag.current = null; };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  }, []);
  function startDrag(e: ReactPointerEvent, day: string) {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    drag.current = latest.current.includes(day) ? 'remove' : 'add';
    apply(day, drag.current);
  }
  /** Touch pointers stay captured by the first cell — find the date under the finger. */
  function dragMove(e: ReactPointerEvent) {
    if (!drag.current || e.pointerType === 'mouse') return;
    const cell = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLButtonElement>('button[data-date]');
    if (cell && !cell.disabled && cell.dataset.date) apply(cell.dataset.date, drag.current);
  }
  return (
    <div className="w-full rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-surface-raised)] p-3" role="group" aria-label="Repeat dates">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="interactive inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--color-muted-bg)]">‹</button>
        <p className="text-sm font-semibold" aria-live="polite">{MONTHS[view.month]} {view.year}</p>
        <button type="button" aria-label="Next month" onClick={() => shift(1)} className="interactive inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--color-muted-bg)]">›</button>
      </div>
      <div className="grid touch-none select-none grid-cols-7 gap-0.5 text-center" onPointerMove={dragMove}>
        {WEEKDAYS.map((d) => <span key={d} aria-hidden="true" className="py-1 text-[11px] font-semibold text-neutral-400">{d}</span>)}
        {monthCells(view.year, view.month).map((day, i) => {
          if (!day) return <span key={`pad-${i}`} />;
          const on = selected.has(day);
          const disabled = day < today || (full && !on);
          return (
            <button key={day} type="button" data-date={day} aria-label={`${formatJobDate(day)}${day === markDate ? ' (original job)' : ''}`} aria-pressed={on} disabled={disabled}
              onPointerDown={(e) => startDrag(e, day)}
              onPointerEnter={() => { if (drag.current) apply(day, drag.current); }}
              // Pointer presses are handled above; a click with no pointer (detail 0) is the keyboard.
              onClick={(e) => { if (e.detail === 0) apply(day, on ? 'remove' : 'add'); }}
              className={`interactive h-9 rounded-md text-sm disabled:cursor-not-allowed disabled:opacity-35 ${on ? 'bg-[var(--color-primary)] font-semibold text-[var(--color-charcoal)]' : 'hover:bg-[var(--color-muted-bg)]'} ${day === markDate ? 'ring-1 ring-inset ring-[var(--color-charcoal)]' : ''}`}>
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-neutral-400">Click dates to add or remove them, or drag across dates to select several. The outlined date is the original job&apos;s.</p>
    </div>
  );
}

/** Limousine → Repeat Jobs: pick a job from the list (filtered as Existing jobs),
 *  pick dates, and create a copy on each — identical details, charges and subcon
 *  cost, except a copy in another Master contract period is re-priced for it
 *  (custom lines carried forward); a new Job ID each. The CCE checks the charges. */
export default function RepeatJobsTab({ jobs, loading, error, companyOf, statusOf, dropoffDateOf, renderDetails, fareOf }: {
  jobs: readonly RepeatSourceJob[];
  loading: boolean;
  error: boolean;
  companyOf: (job: RepeatSourceJob) => string;
  /** Live status, as the Existing / Completed lists show it. */
  statusOf: (job: RepeatSourceJob) => LimousineJobStatus;
  /** Saved end date for a Disposal or timed Transfer, else null. */
  dropoffDateOf: (job: RepeatSourceJob) => string | null;
  /** The ▾ panel's full job details — the same panel as Existing jobs. */
  renderDetails: (job: RepeatSourceJob, id: string) => ReactNode;
  /** The job's fare facts (as Edit Charges prices it), or null when it can't be priced. */
  fareOf: (job: RepeatSourceJob) => (LimousineFare & { accountId?: string }) | null;
}) {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  // Rows opened with the ▾ toggle.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleDetails = (id: string) => setExpanded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  // Every limousine job with a Job ID — existing and completed alike can be repeated.
  const limousineJobs = jobs.filter((j) => jobCodeOf(j.notes) && tripLinesOf(j.notes).length > 0);
  const byId = new Map(limousineJobs.map((j) => [j.id, j]));
  const source = (sourceId && byId.get(sourceId)) || null;

  const repeat = useMutation({
    mutationFn: async () => {
      if (!source) throw new Error('Pick a job first');
      // Copies in another Master contract period are re-priced for it (custom lines carried forward).
      const plan = await planRepeatCharges({
        sourceId: source.id, fare: fareOf(source), dates,
        sourceStart: String(source.start_date).slice(0, 10), sourceEnd: String(source.end_date).slice(0, 10),
      });
      const response = await fetch(`/api/bookings/${source.id}/repeat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dates, charges: plan.charges }) });
      const json = await response.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { jobCode: string; date: string; repriced: boolean }[] };
      if (!response.ok || !json.data) throw new Error(json.error || 'Unable to repeat job');
      return { created: json.data, failed: plan.failed };
    },
    onSuccess: ({ created, failed }) => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
      const list = (jobs: typeof created) => jobs.map((c) => `#${c.jobCode} (${formatJobDate(c.date)})`).join(', ');
      const repriced = created.filter((c) => c.repriced);
      const unpriced = created.filter((c) => failed.some((f) => f.date === c.date));
      setMessage([
        `Created ${created.length} job${created.length === 1 ? '' : 's'}: ${list(created)}.`,
        repriced.length ? `Re-priced for their Master contract period — check the charges: ${list(repriced)}.` : '',
        unpriced.length ? `Couldn’t re-price ${list(unpriced)} (${failed[0].error}) — they keep the original charges; Recalculate in Edit Charges.` : '',
      ].filter(Boolean).join(' '));
      setDates([]);
    },
  });

  function pick(id: string) {
    setSourceId(id === sourceId ? null : id); setDates([]); setMessage(''); repeat.reset();
  }

  function renderList() {
    if (loading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading jobs...</p>;
    if (error) return <EmptyState bare tone="error" title="Could not load jobs" description="The jobs service is unavailable." />;
    if (limousineJobs.length === 0) return <EmptyState bare title="No limousine jobs" description="Jobs will appear here after they are created." />;
    const rows: JobRow[] = limousineJobs.map((j) => {
      const status = statusOf(j);
      return {
        id: j.id, jobCode: jobCodeOf(j.notes), company: companyOf(j), date: String(j.start_date).slice(0, 10),
        time: pickupTimeOf(j.notes), dropoffTime: dropoffTimeOf(j.notes), dropoffDate: dropoffDateOf(j),
        createdAt: String(j.created_at ?? ''), assigned: status !== 'UNASSIGNED', farmOut: parseLimousineNotes(j.notes).jobType === 'OUTSOURCE',
      };
    });
    const shown = filterJobRows(rows, filters);
    if (shown.length === 0) return <EmptyState bare title="No matching jobs" description="Try a different time range, status, company or job ID." />;
    return (
      <ul className="max-h-[32rem] divide-y divide-neutral-100 overflow-y-auto" aria-label="Jobs to repeat">
        {shown.map((r) => {
          const item = byId.get(r.id)!;
          const s = statusOf(item);
          const farmOut = s === 'ASSIGNED' && r.farmOut;
          const fill = s === 'COMPLETED' ? 'limousine-status-completed' : s !== 'ASSIGNED' ? undefined : farmOut ? 'limousine-status-farm-out' : 'limousine-status-assigned';
          const selected = r.id === sourceId;
          const open = expanded.has(r.id);
          const detailsId = `lj-repeat-details-${r.id}`;
          return (
            <li key={r.id} className={`px-5 py-2.5 ${selected ? 'bg-[var(--color-limousine-gold-wash-strong)]' : ''}`}>
              <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-charcoal">{r.company}</span><span className="text-neutral-500"> · #{r.jobCode} · {formatJobDate(r.date)}{r.time ? ` · ${formatTimeRange(r.time, r.dropoffTime, { pickupDate: r.date, dropoffDate: r.dropoffDate })}` : ''}</span></p>
              <StatusBadge status={farmOut ? 'Farm-Out Assigned' : LIMOUSINE_STATUS_LABEL[s]} tone={STATUS_TONE[s]} size="sm" className={fill} />
              <Button type="button" size="sm" variant="outline" aria-pressed={selected}
                className={`limousine-repeat-button ${selected ? 'limousine-repeat-selected' : ''}`} aria-label={`Repeat job #${r.jobCode}`} onClick={() => pick(r.id)}>
                {selected ? 'Selected' : 'Repeat'}
              </Button>
              <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for #${r.jobCode}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleDetails(r.id)}
                className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal">
                <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
              </button>
              </div>
              {open && renderDetails(item, detailsId)}
            </li>
          );
        })}
      </ul>
    );
  }

  const sourceDate = source ? String(source.start_date).slice(0, 10) : '';

  return (
    <section className="card overflow-hidden p-0" aria-labelledby="repeat-jobs-heading">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Limousine</p>
        <h2 id="repeat-jobs-heading" className="mt-1 text-lg font-semibold text-charcoal">Repeat Jobs</h2>
        {message && <p role="status" className="mt-1 text-xs text-emerald-700">{message}</p>}
        <JobListControls idPrefix="lj-repeat" value={filters} onChange={setFilters} />
      </div>
      <div className="grid lg:grid-cols-3">
        <div className="min-w-0 border-[var(--color-warm-border)] lg:col-span-2 lg:border-r">{renderList()}</div>
        <div className="grid min-w-0 content-start gap-3 border-t border-[var(--color-warm-border)] p-5 lg:border-t-0">
          {source ? (
            <>
              <MultiDateCalendar key={source.id} value={dates} onChange={setDates} markDate={sourceDate} />
              {dates.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Selected dates">
                  {dates.map((d) => (
                    <li key={d} className="inline-flex items-center gap-1 rounded-full border border-[var(--color-warm-border)] bg-white py-0.5 pl-2.5 pr-1 text-xs font-semibold text-charcoal">
                      {formatJobDate(d)}
                      <button type="button" aria-label={`Remove ${formatJobDate(d)}`} onClick={() => setDates(dates.filter((x) => x !== d))} className="interactive inline-flex size-5 items-center justify-center rounded-full hover:bg-[var(--color-muted-bg)]">✕</button>
                    </li>
                  ))}
                </ul>
              )}
              {repeat.isError && <p role="alert" className="text-sm text-[var(--color-danger)]">{repeat.error.message}</p>}
              <div>
                <Button type="button" disabled={!dates.length || repeat.isPending} loading={repeat.isPending} onClick={() => { setMessage(''); repeat.mutate(); }}>
                  {dates.length ? `Create ${dates.length} job${dates.length === 1 ? '' : 's'}` : 'Pick dates to repeat'}
                </Button>
              </div>
            </>
          ) : (
            <EmptyState bare title="Pick a job to repeat" />
          )}
        </div>
      </div>
    </section>
  );
}
