'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import CompanySearchField, { type CompanySearchAccount } from './CompanySearchField';
import { chauffeurEndDate, chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';
import {
  ALL, CALENDAR_STATUS_FILTERS, CALENDAR_STATUS_LABEL, DEFAULT_CALENDAR_FILTERS, driversOf, vehiclesOf, filterCalendarJobs, formatMinutes, jobsOnDay, MINUTES_PER_DAY, monthWeeks, packLanes, segmentOnDay, shiftMonth, weekDays,
  type CalendarFilters, type CalendarJob, type DaySegment,
} from '../_lib/jobCalendar';
import { shiftYmd } from '@/lib/limousineRepeat';

type CalendarView = 'month' | 'week';

const VIEWS: { id: CalendarView; label: string }[] = [{ id: 'month', label: 'Monthly' }, { id: 'week', label: 'Weekly' }];
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Job IDs shown in a month cell before "+N more" — 8 rows of 4 (each a quarter of the day's width). */
const MONTH_CELL_MAX = 32;
const LANE_PX = 30;
const HOUR_TICKS = Array.from({ length: 25 }, (_, h) => h);

/** Fill: Completed light blue (Limousine and Chauffeur); otherwise Chauffeur purple, Limousine Unassigned gold / Assigned green (Farm-Out light green). */
function fillOf(job: CalendarJob): string {
  // limousine-calendar-chip keeps the text black on these pale fills (the dark theme makes text white).
  return `limousine-calendar-chip ${statusFillOf(job)}`;
}
function statusFillOf(job: CalendarJob): string {
  if (job.status === 'COMPLETED') return 'bg-[var(--color-limousine-completed)]';
  if (job.kind === 'chauffeur') return 'bg-[var(--color-limousine-chauffeur)]';
  if (job.status === 'UNASSIGNED') return 'bg-[var(--color-limousine-unassigned)]';
  return job.farmOut ? 'bg-[var(--color-limousine-farm-out)]' : 'bg-[var(--color-limousine-assigned)]';
}
const STATUS_TEXT: Record<CalendarJob['status'], string> = { UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', COMPLETED: 'Completed' };
const LEGEND: { label: string; className: string }[] = [
  { label: 'Unassigned', className: 'bg-[var(--color-limousine-unassigned)]' },
  { label: 'Assigned', className: 'bg-[var(--color-limousine-assigned)]' },
  { label: 'Farm-Out Assigned', className: 'bg-[var(--color-limousine-farm-out)]' },
  { label: 'Completed', className: 'bg-[var(--color-limousine-completed)]' },
  { label: 'Chauffeur job (not completed)', className: 'bg-[var(--color-limousine-chauffeur)]' },
];

const codeOf = (job: CalendarJob) => (job.jobCode ? `#${job.jobCode}` : 'No ID');
const timeOf = (job: CalendarJob) => (job.startTime ? `${job.startTime}${job.endTime ? `–${job.endTime}` : ''}` : 'Time not set');
const jobSummary = (job: CalendarJob) =>
  `${codeOf(job)} · ${job.company} · ${job.kind === 'chauffeur' ? 'Chauffeur' : 'Limousine'} · ${timeOf(job)} · Driver: ${job.driver ?? '—'}${job.vehicle ? ` · Vehicle: ${job.vehicle}` : ''} · ${job.farmOut && job.status === 'ASSIGNED' ? 'Farm-Out Assigned' : STATUS_TEXT[job.status]}`;

const ymdFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' });
const minuteFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayLabel = (ymd: string, opts: Intl.DateTimeFormatOptions) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-SG', { timeZone: 'UTC', ...opts });

/** Singapore's date and minute of day, ticking every minute (the "now" line on today's timeline). */
function useSgNow(): { today: string; minute: number } {
  const read = () => {
    const d = new Date();
    const [h, m] = minuteFormat.format(d).split(':').map(Number);
    return { today: ymdFormat.format(d), minute: h * 60 + m };
  };
  const [now, setNow] = useState(read);
  useEffect(() => { const t = setInterval(() => setNow(read()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

/** A chauffeur job on the calendar. */
function calendarJobOfChauffeur(j: ChauffeurJob, account: CompanySearchAccount | undefined): CalendarJob {
  return {
    id: `chauffeur-${j.id}`, kind: 'chauffeur', jobCode: j.jobCode, editable: true, company: account?.accountCode || j.accountName,
    accountId: j.accountId || null, companyName: account?.companyName ?? j.accountName, status: chauffeurJobStatus(j), farmOut: j.jobType === 'OUTSOURCE', driver: j.jobType === 'OUTSOURCE' ? null : j.driverName.trim() || null, vehicle: null,
    startDate: j.jobDate, startTime: j.startTime || null,
    endDate: j.startTime && j.endTime ? chauffeurEndDate(j.jobDate, j.startTime, j.endTime) : j.jobDate, endTime: j.endTime || null,
  };
}

function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-charcoal)] p-1">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className={`interactive rounded-xl px-4 py-2 text-sm font-semibold ${value === o.id ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const STATUS_OPTIONS = [{ value: ALL, label: 'All statuses' }, ...CALENDAR_STATUS_FILTERS.map((s) => ({ value: s, label: CALENDAR_STATUS_LABEL[s] }))];

/** "All …" then the names on the jobs; a picked name stays listed even with no jobs left. */
function nameOptions(allLabel: string, names: string[], picked: string): { value: string; label: string }[] {
  const keep = picked !== ALL && !names.some((n) => n.toLocaleLowerCase() === picked.trim().toLocaleLowerCase());
  return [{ value: ALL, label: allLabel }, ...names.map((n) => ({ value: n, label: n })), ...(keep ? [{ value: picked, label: picked }] : [])];
}

interface Props {
  /** Limousine jobs, already mapped (status, company, times). */
  limousineJobs: CalendarJob[];
  loading: boolean;
  error: boolean;
  /** The Limousine accounts — the Company search's suggestions, and chauffeur jobs' account codes. */
  accounts: CompanySearchAccount[];
  /** Open a job in Edit Details (a Limousine job by its booking id, a Chauffeur job as loaded here). */
  onOpenLimousine: (bookingId: string) => void;
  onOpenChauffeur: (job: ChauffeurJob) => void;
}

/** Click / Enter on a job opens it in Edit Details. */
const CHIP_BUTTON = 'interactive w-full cursor-pointer text-inherit hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-charcoal)] disabled:cursor-default disabled:hover:brightness-100';

/** Calendar — every Limousine and Chauffeur job by month (Job IDs) or by week (timings on a to-scale day timeline). */
export default function CalendarTab({ limousineJobs, loading, error, accounts, onOpenLimousine, onOpenChauffeur }: Props) {
  const { today, minute } = useSgNow();
  const [view, setView] = useState<CalendarView>('month');
  const [filters, setFilters] = useState<CalendarFilters>(DEFAULT_CALENDAR_FILTERS);
  const [anchor, setAnchor] = useState(today);

  const chauffeurQuery = useQuery<{ data: ChauffeurJob[] }>({
    queryKey: ['chauffeur-jobs'],
    queryFn: async () => {
      const response = await fetch('/api/chauffeur-jobs');
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) throw new Error(data.error || 'Unable to load chauffeur jobs');
      return data;
    },
  });
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const chauffeurJobs = (chauffeurQuery.data?.data ?? []).map((j) => calendarJobOfChauffeur(j, accountById.get(j.accountId)));
  // Limousine and Chauffeur jobs together — Chauffeur jobs are told apart by their purple fill.
  const allJobs = [...limousineJobs, ...chauffeurJobs];
  const driverOptions = nameOptions('All drivers', driversOf(allJobs), filters.driver);
  const vehicleOptions = nameOptions('All vehicles', vehiclesOf(allJobs), filters.vehicle);
  const jobs = filterCalendarJobs(allJobs, filters);

  const days = view === 'month' ? monthWeeks(anchor).flat() : weekDays(anchor);
  const title = view === 'month'
    ? dayLabel(anchor, { month: 'long', year: 'numeric' })
    : `${dayLabel(days[0], { day: 'numeric', month: 'short' })} – ${dayLabel(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const move = (delta: number) => setAnchor((a) => (view === 'month' ? shiftMonth(a, delta) : shiftYmd(a, delta * 7)));
  const openWeek = (ymd: string) => { setAnchor(ymd); setView('week'); };
  const chauffeurById = new Map((chauffeurQuery.data?.data ?? []).map((j) => [`chauffeur-${j.id}`, j]));
  const openJob = (job: CalendarJob) => {
    if (!job.editable) return;
    if (job.kind === 'limousine') { onOpenLimousine(job.id); return; }
    const c = chauffeurById.get(job.id);
    if (c) onOpenChauffeur(c);
  };

  const loadFailed = error || chauffeurQuery.isError;
  const isLoading = loading || chauffeurQuery.isLoading;

  return (
    <section role="tabpanel" className="space-y-4 p-4" aria-label="Job calendar">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Calendar view" options={VIEWS} value={view} onChange={setView} />
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => move(-1)} aria-label={view === 'month' ? 'Previous month' : 'Previous week'}>‹</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setAnchor(today)}>Today</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => move(1)} aria-label={view === 'month' ? 'Next month' : 'Next week'}>›</Button>
        </div>
      </div>

      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--color-warm-border)] px-5 py-4">
          <div className="flex flex-wrap items-end gap-4">
            <h2 aria-live="polite" className="text-lg font-semibold text-charcoal">{title}</h2>
            <CompanySearchField id="lj-calendar-company" label="Company" accounts={accounts} value={{ text: filters.companyText, account: accounts.find((a) => a.id === filters.accountId) ?? null }}
              onChange={(v) => setFilters((f) => ({ ...f, companyText: v.text, accountId: v.account?.id ?? null }))} />
            <Select id="lj-calendar-driver" className="w-52" label="Driver" options={driverOptions} value={filters.driver} onChange={(e) => setFilters((f) => ({ ...f, driver: e.target.value }))} />
            <Select id="lj-calendar-vehicle" className="w-44" label="Vehicle" options={vehicleOptions} value={filters.vehicle} onChange={(e) => setFilters((f) => ({ ...f, vehicle: e.target.value }))} />
            <Select id="lj-calendar-status" className="w-52" label="Status" options={STATUS_OPTIONS} value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as CalendarFilters['status'] }))} />
          </div>
          <ul aria-label="Status colours" className="flex flex-wrap gap-3 text-xs text-neutral-600">
            {LEGEND.map((l) => <li key={l.label} className="flex items-center gap-1.5"><span aria-hidden="true" className={`size-3 rounded-sm ${l.className}`} />{l.label}</li>)}
          </ul>
        </div>
        {isLoading ? <p className="px-5 py-8 text-sm text-neutral-500">Loading jobs...</p>
          : loadFailed ? <EmptyState bare tone="error" title="Could not load jobs" description="The jobs service is unavailable." />
          : view === 'month'
            ? <MonthGrid days={days} month={anchor.slice(0, 7)} today={today} jobs={jobs} onOpenWeek={openWeek} onOpenJob={openJob} />
            : <WeekTimeline days={days} today={today} nowMinute={minute} jobs={jobs} onOpenJob={openJob} />}
      </div>
    </section>
  );
}

/** Monthly — each day lists its Job IDs. */
function MonthGrid({ days, month, today, jobs, onOpenWeek, onOpenJob }: { days: string[]; month: string; today: string; jobs: CalendarJob[]; onOpenWeek: (ymd: string) => void; onOpenJob: (job: CalendarJob) => void }) {
  return (
    <div className="overflow-x-auto">
      <div role="grid" aria-label="Jobs by day" className="grid min-w-[1400px] grid-cols-7">
        <div role="row" className="contents">
          {WEEKDAY_LABELS.map((d) => <div key={d} role="columnheader" className="label-th border-b border-[var(--color-warm-border)] bg-[var(--color-cream)] px-2 py-2 text-center">{d}</div>)}
        </div>
        {days.map((ymd, i) => {
          const dayJobs = jobsOnDay(jobs, ymd);
          const shown = dayJobs.slice(0, MONTH_CELL_MAX);
          const inMonth = ymd.startsWith(month);
          const isToday = ymd === today;
          return (
            <div key={ymd} role="gridcell" aria-current={isToday ? 'date' : undefined} data-today={isToday || undefined}
              aria-label={`${dayLabel(ymd, { weekday: 'long', day: 'numeric', month: 'long' })}: ${dayJobs.length} job${dayJobs.length === 1 ? '' : 's'}`}
              className={`flex min-h-56 flex-col gap-1 border-b border-[var(--color-warm-border)] p-1.5 ${i % 7 ? 'border-l' : ''} ${inMonth ? 'bg-white' : 'bg-[var(--color-cream)]'} ${isToday ? 'relative z-[1] rounded-sm ring-2 ring-inset ring-[var(--color-danger)]' : ''}`}>
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => onOpenWeek(ymd)} title="Open this week"
                  className={`interactive inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold ${isToday ? 'bg-[var(--color-charcoal)] text-white' : inMonth ? 'text-charcoal hover:bg-neutral-100' : 'text-neutral-400 hover:bg-neutral-100'}`}>
                  {Number(ymd.slice(8))}
                </button>
                {dayJobs.length > 0 && <span className="text-[11px] font-medium text-neutral-500">{dayJobs.length}</span>}
              </div>
              {/* Four Job IDs a row, each a quarter of the day's width. */}
              <ul className="grid grid-cols-4 gap-0.5">
                {shown.map((job) => (
                  <li key={job.id} className={`overflow-hidden truncate rounded-sm px-0.5 py-px text-center font-mono text-xs font-bold leading-5 text-[var(--color-charcoal)] ${fillOf(job)} ${inMonth ? '' : 'opacity-60'}`}>
                    <button type="button" title={`${jobSummary(job)}${job.editable ? ' — click to edit' : ''}`} aria-label={`${job.editable ? 'Edit ' : ''}${jobSummary(job)}`} disabled={!job.editable}
                      onClick={() => onOpenJob(job)} className={`${CHIP_BUTTON} block truncate px-0.5 py-px`}>
                      {job.jobCode ?? '—'}
                    </button>
                  </li>
                ))}
              </ul>
              {dayJobs.length > MONTH_CELL_MAX && (
                <button type="button" onClick={() => onOpenWeek(ymd)} className="interactive self-start rounded px-1 text-[11px] font-semibold text-neutral-600 hover:text-charcoal">
                  +{dayJobs.length - MONTH_CELL_MAX} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const pct = (min: number) => `${(min / MINUTES_PER_DAY) * 100}%`;

/** Weekly — one to-scale 24-hour timeline per day, overlapping jobs stacked. */
function WeekTimeline({ days, today, nowMinute, jobs, onOpenJob }: { days: string[]; today: string; nowMinute: number; jobs: CalendarJob[]; onOpenJob: (job: CalendarJob) => void }) {
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[900px]">
        {/* Hour scale */}
        <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]">
          <div className="label-th px-3 py-2">Day</div>
          <div className="relative h-8" aria-hidden="true">
            {HOUR_TICKS.filter((h) => h % 2 === 0).map((h) => (
              <span key={h} className="absolute top-2 -translate-x-1/2 text-[11px] tabular-nums text-neutral-500 first:translate-x-0 last:-translate-x-full" style={{ left: pct(h * 60) }}>
                {String(h).padStart(2, '0')}:00
              </span>
            ))}
          </div>
        </div>
        {days.map((ymd) => {
          const dayJobs = jobsOnDay(jobs, ymd);
          const segments = dayJobs.map((j) => segmentOnDay(j, ymd)).filter((s): s is DaySegment => s !== null);
          const untimed = dayJobs.filter((j) => !j.startTime);
          const lanes = packLanes(segments);
          const isToday = ymd === today;
          return (
            <div key={ymd} aria-current={isToday ? 'date' : undefined} data-today={isToday || undefined}
              className={`grid grid-cols-[8.5rem_minmax(0,1fr)] border-b border-[var(--color-warm-border)] bg-white last:border-b-0 ${isToday ? 'relative z-[1] rounded-sm ring-2 ring-inset ring-[var(--color-danger)]' : ''}`}>
              <div className="px-3 py-2">
                <p className={`text-sm font-semibold ${isToday ? 'text-[var(--color-charcoal)]' : 'text-charcoal'}`}>{dayLabel(ymd, { weekday: 'short', day: 'numeric', month: 'short' })}{isToday && <span className="ml-1.5 rounded bg-[var(--color-charcoal)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[var(--tracking-label)] text-white">Today</span>}</p>
                <p className="text-xs text-neutral-500">{dayJobs.length ? `${dayJobs.length} job${dayJobs.length === 1 ? '' : 's'}` : 'No jobs'}</p>
              </div>
              <div className="border-l border-[var(--color-warm-border)] py-1.5">
                <div role="list" aria-label={`Timeline for ${dayLabel(ymd, { weekday: 'long', day: 'numeric', month: 'long' })}`}
                  className="relative" style={{ height: Math.max(1, lanes.length) * LANE_PX + 4 }}>
                  {/* Hour gridlines, stronger every 6 hours */}
                  {HOUR_TICKS.map((h) => <span key={h} aria-hidden="true" className={`absolute inset-y-0 w-px ${h % 6 ? 'bg-neutral-100' : 'bg-neutral-200'}`} style={{ left: pct(h * 60) }} />)}
                  {isToday && <span aria-hidden="true" title={`Now ${formatMinutes(nowMinute)}`} className="absolute inset-y-0 z-10 w-0.5 bg-[var(--color-danger)]" style={{ left: pct(nowMinute) }} />}
                  {lanes.flat().map(({ segment: s, lane }) => (
                    <div key={s.job.id} role="listitem"
                      className={`absolute overflow-hidden text-[13px] font-bold text-[var(--color-charcoal)] ${fillOf(s.job)} ${s.continuesBefore ? 'rounded-l-none' : 'rounded-l'} ${s.continuesAfter ? 'rounded-r-none' : 'rounded-r'} ${s.openEnded ? 'border border-dashed border-[var(--color-charcoal)]/50' : ''}`}
                      style={{ left: pct(s.start), width: pct(s.end - s.start), minWidth: 4, top: lane * LANE_PX + 2, height: LANE_PX - 4 }}>
                      <button type="button" title={jobSummary(s.job) + (s.openEnded ? ' (no end time — shown as 1 hour)' : '') + (s.job.editable ? ' — click to edit' : '')} aria-label={`${s.job.editable ? 'Edit ' : ''}${jobSummary(s.job)}`} disabled={!s.job.editable}
                        onClick={() => onOpenJob(s.job)} className={`${CHIP_BUTTON} flex h-full items-center whitespace-nowrap px-1.5 text-left`}>
                        {s.continuesBefore && <span aria-hidden="true" className="mr-0.5">‹</span>}
                        <span className="tabular-nums">{s.continuesBefore ? '00:00' : formatMinutes(s.start)}</span>
                        <span className="ml-1 font-mono">{codeOf(s.job)}</span>
                        <span className="ml-1 font-semibold">{s.job.company}</span>
                        {s.continuesAfter && <span aria-hidden="true" className="ml-auto pl-0.5">›</span>}
                      </button>
                    </div>
                  ))}
                </div>
                {untimed.length > 0 && (
                  <ul className="mt-1 flex flex-wrap items-center gap-1 px-1" aria-label="Jobs without a time">
                    <li className="text-[11px] text-neutral-500">Time not set:</li>
                    {untimed.map((j) => (
                      <li key={j.id} className={`overflow-hidden rounded font-mono text-[13px] font-bold text-[var(--color-charcoal)] ${fillOf(j)}`}>
                        <button type="button" title={jobSummary(j)} aria-label={`${j.editable ? 'Edit ' : ''}${jobSummary(j)}`} disabled={!j.editable} onClick={() => onOpenJob(j)} className={`${CHIP_BUTTON} block px-1.5 py-0.5`}>{codeOf(j)}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
