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
  onPick: (iso: string) => void;
}

/**
 * One day of the month grid: the date, the day's job count, and a stack of
 * three bars showing how full each timed lane is. Days with no jobs stay
 * deliberately quiet — no zeroes, no empty bars.
 */
export default function CalendarDayCell({
  cell, day, capacities, isToday, isSelected, isRover, onPick,
}: CalendarDayCellProps) {
  const total = day?.total ?? 0;
  const completed = day?.statuses.completed ?? 0;
  const outstanding = day?.statuses.outstanding ?? 0;

  return (
    <button
      type="button"
      data-iso={cell.iso}
      tabIndex={isRover ? 0 : -1}
      onClick={() => onPick(cell.iso)}
      aria-label={dayAriaLabel(cell.iso, total)}
      aria-current={isSelected ? 'date' : undefined}
      className={cn(
        'interactive flex min-h-[52px] flex-col gap-1 rounded-lg border p-1.5 text-left sm:min-h-[88px] sm:p-2',
        'transition-colors hover:border-charcoal/40',
        isSelected
          ? 'border-charcoal bg-[var(--color-primary-100)]'
          : 'border-[var(--color-warm-border)]',
        !isSelected && (isWeekendColumn(cell.weekday) ? 'bg-[var(--color-muted-bg)]' : 'bg-white'),
        isToday && 'ring-2 ring-[var(--color-primary)] ring-offset-1',
        !cell.inMonth && 'opacity-55',
      )}
    >
      <span className="flex items-baseline justify-between gap-1">
        <span
          className={cn(
            'text-xs text-tabular',
            cell.inMonth ? 'font-semibold text-charcoal' : 'text-neutral-500',
            isToday && 'text-[var(--color-primary-accessible)]',
          )}
        >
          {cell.day}
        </span>
        {total > 0 && (
          <span className="font-display text-sm leading-none font-bold text-charcoal text-tabular">
            {total}
          </span>
        )}
      </span>

      {total > 0 && (
        <span className="flex flex-col gap-px" aria-hidden>
          {TIMED_SLOT_META.map((sm) => {
            const capacity = capacities[sm.key] ?? sm.maxSlots ?? 0;
            const count = day?.bySlot[sm.key] ?? 0;
            return (
              <span
                key={sm.key}
                className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--color-warm-border)]"
              >
                <span
                  className={cn('block h-full rounded-full', FILL_CLASS[slotFill(count, capacity)])}
                  style={{ width: `${slotFillPct(count, capacity)}%` }}
                />
              </span>
            );
          })}
        </span>
      )}

      {total > 0 && (
        <span className="hidden text-[10px] leading-tight text-neutral-500 text-tabular sm:block">
          {completed > 0 && `${completed} done`}
          {completed > 0 && outstanding > 0 && ' · '}
          {outstanding > 0 && `${outstanding} open`}
        </span>
      )}
    </button>
  );
}
