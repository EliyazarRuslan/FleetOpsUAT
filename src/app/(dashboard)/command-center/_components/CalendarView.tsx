'use client';

import { fmtCalendarDay } from '@/lib/format/date';
import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { Skeleton } from '@/components/ui/Skeleton';
import { addDaysIso, monthSg, todaySg } from '@/lib/sgTime';
import { TIMED_SLOT_META } from '../_lib/constants';
import {
  addMonths,
  buildMonthGrid,
  fmtMonthLabel,
  monthOf,
  monthStart,
  pastOpenCount,
  pastOpenTotal,
  summarizeMonth,
  CALENDAR_PICK_VIEW,
  WEEKDAY_LABELS,
  type CalendarDay,
} from '../_lib/calendar';
import CalendarDayCell from './CalendarDayCell';
import type { PlannerView } from '../_lib/types';

interface CalendarResponse {
  success: boolean;
  data: { month: string; days: CalendarDay[]; capacities: Record<string, number> };
}

interface CalendarViewProps {
  /** The planner's current date — highlighted, and the month the grid opens on. */
  selectedDate: string;
  /** Picking a day sets the planner date and opens it in `view` (the Board). */
  onPickDate: (iso: string, view: PlannerView) => void;
}

/** Arrow keys move a week or a day; the grid holds a single roving tab stop. */
const ARROW_DELTA: Record<string, number> = {
  ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
};

/**
 * Month-at-a-glance view of the planner: which days carry jobs, and how full
 * each day's timed lanes are against their effective capacity.
 */
export default function CalendarView({ selectedDate, onPickDate }: CalendarViewProps) {
  const todayIso = todaySg();
  const [month, setMonth] = useState(() => monthOf(selectedDate));
  const cells = buildMonthGrid(month);

  // One tab stop for the whole grid; arrows move it. Starts on the planner's
  // date when that day is on this grid, else on the first of the month.
  const defaultRover = cells.some((c) => c.iso === selectedDate) ? selectedDate : monthStart(month);
  const [rover, setRover] = useState(defaultRover);
  const [seenMonth, setSeenMonth] = useState(month);
  if (seenMonth !== month) {
    setSeenMonth(month);
    setRover(defaultRover);
  }

  const gridRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery<CalendarResponse>({
    queryKey: ['detailing-calendar', month],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/calendar?month=${month}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const days = data?.data.days ?? [];
  const capacities = data?.data.capacities ?? {};
  const byDate = new Map(days.map((d) => [d.date, d]));
  const summary = summarizeMonth(days, capacities);
  const pastOpen = pastOpenTotal(days, todayIso);
  const pickDay = (iso: string) => onPickDate(iso, CALENDAR_PICK_VIEW);

  function moveRover(event: React.KeyboardEvent<HTMLDivElement>) {
    const delta = ARROW_DELTA[event.key];
    let next: string | undefined;
    if (delta) next = addDaysIso(rover, delta);
    else if (event.key === 'Home') next = cells[0].iso;
    else if (event.key === 'End') next = cells[cells.length - 1].iso;
    else return;
    // Stay inside the rendered grid — paging months on an arrow key would move
    // focus somewhere the user can't see.
    if (!cells.some((c) => c.iso === next)) return;
    event.preventDefault();
    setRover(next);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${next}"]`)?.focus();
  }

  return (
    <section aria-label="Planner calendar">
      {/* Month nav + quiet month summary */}
      <div className="flat-toolbar flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMonth(addMonths(month, -1))}
            aria-label="Previous month"
            className="interactive touch-hit inline-flex size-9 items-center justify-center rounded-md bg-neutral-100 hover:bg-neutral-200"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          </button>
          <h2 className="min-w-[9.5rem] text-center text-base font-semibold text-ink">
            {fmtMonthLabel(month)}
          </h2>
          <button
            type="button"
            onClick={() => setMonth(addMonths(month, 1))}
            aria-label="Next month"
            className="interactive touch-hit inline-flex size-9 items-center justify-center rounded-md bg-neutral-100 hover:bg-neutral-200"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMonth(monthSg())}
          title="Jump to this month"
          className="interactive touch-hit rounded-md bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-500 hover:bg-neutral-100 hover:text-ink"
        >
          Today
        </button>

        <dl className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
          <div className="flex items-center gap-1.5">
            <dt className="">Jobs</dt>
            <dd className="font-semibold text-ink text-tabular">{summary.totalJobs}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="">Busiest</dt>
            <dd className="font-semibold text-ink text-tabular">
              {summary.busiestDate
                ? `${fmtCalendarDay(summary.busiestDate, 'short')} · ${summary.busiestTotal}`
                : '—'}
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt title="Days where every timed lane is at or over capacity">Days full</dt>
            <dd className="font-semibold text-ink text-tabular">{summary.daysAtCapacity}</dd>
          </div>
          {pastOpen > 0 && (
            <div className="flex items-center gap-1.5">
              <dt title="Jobs on days before today that are not completed, failed, cancelled or ready to return">Still open from past days</dt>
              <dd className="font-semibold text-[var(--status-danger-fg)] text-tabular">{pastOpen}</dd>
            </div>
          )}
        </dl>
      </div>

      {isError && (
        <div className="flat-band">
        <ErrorInlineAlert
          tone="danger"
          message="Couldn’t load the month."
          action={
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className={cn('touch-hit font-semibold underline underline-offset-2 enabled:hover:opacity-80', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
            >
              {isFetching ? 'Retrying…' : 'Retry'}
            </button>
          }
        />
        </div>
      )}

      {!isLoading && !isError && days.length === 0 && (
        <div className="flat-band">
          <EmptyState
            bare
            className="py-6"
            title={`No jobs in ${fmtMonthLabel(month)}`}
            description="Pick a day below to open it on the Board, or page to another month."
          />
        </div>
      )}

      <div className="grid grid-cols-7 border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]" aria-hidden>
        {WEEKDAY_LABELS.map((label) => (
          <span key={label} className="label-th px-1 py-1.5 text-center text-xs">
            {label.slice(0, 1)}
            <span className="hidden sm:inline">{label.slice(1)}</span>
          </span>
        ))}
      </div>

      {isLoading ? (
        <div className="overflow-hidden">
          <output className="-mr-px grid grid-cols-7" aria-busy="true" aria-label="Loading month">
            {cells.map((cell) => (
              <Skeleton key={cell.iso} className="min-h-[52px] rounded-none border-b border-r border-[var(--color-warm-border)] sm:min-h-[88px]" />
            ))}
          </output>
        </div>
      ) : (
        // The handler lives on the container, not the cells: it only redirects
        // focus between the buttons that already handle their own Enter/Space.
        // Cells split by 1px rules; the grid overhangs by 1px so the outer edge rules vanish.
        <div className="overflow-hidden">
        <div
          ref={gridRef}
          onKeyDown={moveRover}
          className="-mr-px grid grid-cols-7"
        >
          {cells.map((cell) => (
            <CalendarDayCell
              key={cell.iso}
              cell={cell}
              day={byDate.get(cell.iso)}
              capacities={capacities}
              isToday={cell.iso === todayIso}
              isSelected={cell.iso === selectedDate}
              isRover={cell.iso === rover}
              pastOpen={pastOpenCount(byDate.get(cell.iso), todayIso)}
              onPick={pickDay}
            />
          ))}
        </div>
        </div>
      )}

      <p className="flat-band text-xs text-neutral-500">
        Bars are {TIMED_SLOT_META.map((sm) => sm.label.slice(0, 4)).join(' · ')} fill against each
        lane’s capacity — gold while there is room, amber at capacity, red over it. A red “open”
        tag marks a past day with jobs still not done. Pick a day to open it on the Board.
      </p>
    </section>
  );
}
