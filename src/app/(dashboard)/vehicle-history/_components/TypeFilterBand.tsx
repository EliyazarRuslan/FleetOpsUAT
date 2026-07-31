'use client';

import { cn } from '@/lib/utils';
import { TYPE_DOT, TYPE_LABEL, TYPE_ORDER } from '../_lib/eventTypes';
import type { TypeFilterState } from '../_lib/typeFilter';
import type { VehicleEventType } from '../_lib/types';

interface TypeFilterBandProps {
  counts: Record<VehicleEventType, number> | undefined;
  selected: TypeFilterState;
  onToggle: (type: VehicleEventType) => void;
  onClear: () => void;
}

/**
 * The stat band and the filter control are the same thing: each chip states how
 * many of that kind exist and switches it on or off. Nothing recorded → the
 * chip stays visible but muted, so the absence is itself information.
 */
export default function TypeFilterBand({ counts, selected, onToggle, onClear }: TypeFilterBandProps) {
  const filtering = selected.length > 0;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label-th">Filter by what happened</h2>
        {filtering && (
          <button
            type="button"
            onClick={onClear}
            className="interactive rounded-md text-[11px] font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500 hover:text-[var(--color-primary-accessible)]"
          >
            Show all types
          </button>
        )}
      </div>

      {/* Chips scroll sideways on narrow screens rather than reflowing into a
          tall block that pushes the timeline off the fold. */}
      <div
        role="group"
        aria-label="Event type filters"
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-x-visible"
      >
        {TYPE_ORDER.map((type) => {
          const count = counts?.[type] ?? 0;
          const empty = count === 0;
          const active = selected.includes(type);

          return (
            <button
              key={type}
              type="button"
              disabled={empty}
              aria-pressed={active}
              onClick={() => onToggle(type)}
              className={cn(
                'interactive flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2',
                active
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]'
                  : 'border-[var(--color-warm-border)] bg-white hover:border-[var(--color-primary)]/50 hover:bg-[var(--color-muted-bg)]',
                empty && 'cursor-not-allowed opacity-50 hover:border-[var(--color-warm-border)] hover:bg-white',
              )}
            >
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', empty ? 'bg-neutral-300' : TYPE_DOT[type])} />
              <span className="text-[11px] font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">
                {TYPE_LABEL[type]}
              </span>
              <span className="text-tabular text-sm font-semibold text-charcoal">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
