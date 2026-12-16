'use client';

import { cn } from '@/lib/utils';
import { TIMED_SLOT_META } from '../_lib/constants';
import {
  dayAriaLabel,
  isWeekendColumn,
  slotFill,
  slotFillPct,
  type CalendarDay,
  type MonthCell,
  type SlotFill,
} from '../_lib/calendar';
import { CspSpan } from '@/components/security/Csp';


/** Lane bar colour by how close the lane is to its effective capacity. */
const FILL_CLASS: Record<SlotFill, string> = {
  empty: '',
  partial: 'bg-[var(--color-primary)]',
  full: 'bg-[var(--color-warning)]',
  over: 'bg-[var(--color-danger)]',
};

interface CalendarDayCellProps {
  cell: MonthCell;
  day: CalendarDay | undefined;
  capacities: Record<string, number>;
  isToday: boolean;
  isSelected: boolean;
  /** Roving tabindex — exactly one cell in the grid is tabbable. */
  isRover: boolean;
  /** Jobs still open on a past day — flagged in red; 0 for today and later. */
  pastOpen: number;
  onPick: (iso: string) => void;
}

/** Cell shell classes — rule-split cell, selection mark, weekend tint, out-of-month fade. */
function cellClassName(cell: MonthCell, isSelected: boolean, pastOpen: number): string {
  return cn(
    // flat-cal-day: flat focus (inset outline) and hover rules for tinted cells.
    'flat-cal-day interactive flex min-h-[52px] flex-col gap-1 border-b border-r border-[var(--color-warm-border)] p-1.5 text-left sm:min-h-[88px] sm:p-2',
    'transition-colors hover:bg-[var(--color-muted-bg)]',
    // The picked day carries the flat selection mark (gold bar + tint); today is the gold day number only.
    isSelected && 'flat-selected',
    !isSelected && (isWeekendColumn(cell.weekday) ? 'flat-cal-weekend bg-[var(--color-muted-bg)]' : 'bg-surface-raised'),
    // A past day with open jobs: inset red mark (a bar, not a box).
    pastOpen > 0 && 'flat-past-open',
    !cell.inMonth && 'opacity-55',
  );
}

/** Day-of-month number classes — bold in-month, muted otherwise, gold today. */
function dayNumberClassName(cell: MonthCell, isToday: boolean): string {
  return cn(
    'text-xs text-tabular',
    cell.inMonth ? 'font-semibold text-ink' : 'text-neutral-500',
    isToday && 'text-[var(--color-primary-accessible)]',
  );
}

/** Job counts for the day; all zero when the day has no data. */
function dayCounts(day: CalendarDay | undefined) {
  return {
    total: day?.total ?? 0,
    completed: day?.statuses.completed ?? 0,
    outstanding: day?.statuses.outstanding ?? 0,
  };
}

/**
 * One day of the month grid: the date, the day's job count, and a stack of
 * three bars showing how full each timed lane is. Days with no jobs stay
 * deliberately quiet — no zeroes, no empty bars.
 */
export default function CalendarDayCell({
  cell, day, capacities, isToday, isSelected, isRover, pastOpen, onPick,
}: CalendarDayCellProps) {
  const { total, completed, outstanding } = dayCounts(day);

  return (
    <button
      type="button"
      data-iso={cell.iso}
      tabIndex={isRover ? 0 : -1}
      onClick={() => onPick(cell.iso)}
      aria-label={dayAriaLabel(cell.iso, total, pastOpen)}
      aria-current={isSelected ? 'date' : undefined}
      className={`dashboard-touch ${cellClassName(cell, isSelected, pastOpen)}`}
    >
      <span className="flex items-baseline justify-between gap-1">
        <span className={dayNumberClassName(cell, isToday)}>
          {cell.day}
        </span>
        {total > 0 && (
          <span className="text-sm leading-none font-bold text-ink text-tabular">
            {total}
          </span>
        )}
      </span>

      {total > 0 && <LaneFillBars day={day} capacities={capacities} />}

      {pastOpen > 0 && <PastOpenFlag count={pastOpen} />}

      {total > 0 && <DayStatusSummary completed={completed} outstanding={outstanding} />}
    </button>
  );
}

/** One thin bar per timed lane, filled by count / effective capacity. */
function LaneFillBars({
  day,
  capacities,
}: {
  day: CalendarDay | undefined;
  capacities: Record<string, number>;
}) {
  return (
    <span className="flex flex-col gap-px" aria-hidden>
      {TIMED_SLOT_META.map((sm) => {
        const capacity = capacities[sm.key] ?? sm.maxSlots ?? 0;
        const count = day?.bySlot[sm.key] ?? 0;
        return (
          <span
            key={sm.key}
            className="h-[3px] w-full overflow-hidden rounded-sm bg-[var(--color-warm-border)]"
          >
            <CspSpan
              className={cn('block h-full rounded-xs', FILL_CLASS[slotFill(count, capacity)])}
              style={{ width: `${slotFillPct(count, capacity)}%` }}
            />
          </span>
        );
      })}
    </span>
  );
}

/** "N done · M open" — each half only when non-zero (sm+ only). */
function DayStatusSummary({ completed, outstanding }: { completed: number; outstanding: number }) {
  return (
    <span className="hidden text-xs leading-tight text-neutral-500 text-tabular sm:block">
      {completed > 0 && `${completed} done`}
      {completed > 0 && outstanding > 0 && ' · '}
      {outstanding > 0 && `${outstanding} open`}
    </span>
  );
}

/** Red tag on a past day that still has jobs to do (visible on phones too). */
function PastOpenFlag({ count }: { count: number }) {
  return (
    <span
      className="chip-danger inline-flex w-fit items-center gap-1 rounded-sm px-1.5 text-xs leading-4 font-semibold text-tabular"
      aria-hidden
      title={`${count} still open`}
    >
      <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01" />
      </svg>
      {count}
      <span className="hidden sm:inline">open</span>
    </span>
  );
}
