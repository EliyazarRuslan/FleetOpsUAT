'use client';

import { cn } from '@/lib/utils';
import { useState } from 'react';
import { TYPE_DOT, TYPE_LABEL, TYPE_ORDER } from '../_lib/eventTypes';
import type { TypeFilterState } from '../_lib/typeFilter';
import type { VehicleEventType } from '../_lib/types';

interface TypeFilterBandProps {
  counts: Record<VehicleEventType, number> | undefined;
  failedSources?: VehicleEventType[];
  selected: TypeFilterState;
  onToggle: (type: VehicleEventType) => void;
  onClear: () => void;
}

/**
 * The stat band and the filter control are the same thing: each chip states how
 * many of that kind exist and switches it on or off. Nothing recorded → the
 * chip stays visible but muted, so the absence is itself information.
 */
export default function TypeFilterBand({ counts, failedSources = [], selected, onToggle, onClear }: TypeFilterBandProps) {
  const filtering = selected.length > 0;
  const selectedSet = new Set(selected);
  const failedSet = new Set(failedSources);
  const [showMore, setShowMore] = useState(false);
  const visible = TYPE_ORDER.filter(type => showMore || (counts?.[type] ?? 0) > 0 || selectedSet.has(type));

  return (
    <div className="min-w-0 max-w-full space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label-th">Activity types</h2>
        {filtering && (
          <button
            type="button"
            onClick={onClear}
            // flat-allow: text button focus radius
            className="interactive rounded-md text-xs font-medium text-neutral-500 hover:text-[var(--color-primary-accessible)]"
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
        {/* flat-allow: filter chip keeps its frame */}
        <button type="button" onClick={onClear} aria-pressed={!filtering} className={cn('interactive min-h-11 shrink-0 rounded-md border px-3 text-sm font-semibold', !filtering ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]' : 'border-[var(--color-warm-border)] bg-surface-raised')}>All activity</button>
        {visible.map((type) => {
          const count = counts?.[type] ?? 0;
          const known = counts !== undefined && !failedSet.has(type);
          const empty = known && count === 0;
          const active = selectedSet.has(type);

          return (
            <button
              key={type}
              type="button"
              disabled={empty && !active && counts !== undefined}
              aria-pressed={active}
              onClick={() => onToggle(type)}
              className={cn(
                // flat-allow: filter chip keeps its frame
                'interactive flex min-h-11 shrink-0 items-center gap-2 rounded-md border px-3 py-2',
                active
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]'
                  : 'border-[var(--color-warm-border)] bg-surface-raised hover:border-[var(--color-primary)]/50 hover:bg-[var(--color-muted-bg)]',
                empty && 'disabled:cursor-not-allowed disabled:text-disabled-fg hover:border-[var(--color-warm-border)] hover:bg-surface-raised',
                // polish-allow:disabled-fade Selected empty filters remain clickable to clear them.
                empty && active && 'opacity-50',
              )}
            >
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', empty ? 'bg-neutral-300' : TYPE_DOT[type])} />
              <span className={cn('text-sm font-medium', (!empty || active) && 'text-neutral-600')}>
                {TYPE_LABEL[type]}
              </span>
              <span className={cn('text-sm font-semibold tabular-nums', (!empty || active) && 'text-ink')}>{known ? count : '—'}</span>
            </button>
          );
        })}
        {/* flat-allow: text button */}
        <button type="button" aria-expanded={showMore} onClick={() => setShowMore(value => !value)} className="interactive min-h-11 shrink-0 rounded-md px-3 text-xs font-semibold text-neutral-600">{showMore ? 'Fewer filters' : 'More filters'}</button>
      </div>
    </div>
  );
}
