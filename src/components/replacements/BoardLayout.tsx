'use client';

import { FOCUS_RING_INSET } from '@/components/ui/controlStates';
import type { ReactNode } from 'react';

/**
 * Read-only kanban board primitives for the Vehicle Availability & Replacement
 * module. Reuses the Command Center KanbanBoard visual language (column shell,
 * tinted header band matching the table group bands, thin-bordered cards) but
 * carries no drag/drop — status mutations have cascade side effects, so a
 * card opens the vehicle's detail panel, where edits happen.
 */

/** Horizontally scrollable column track. */
export function BoardScroller({ children }: { children: ReactNode }) {
  return <div className="flex overflow-x-auto">{children}</div>;
}

/** A single status column: a tinted group band (label + count pill) over a stacked card list, split from its neighbour by a 1px rule. */
export function BoardColumn({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="flex w-72 shrink-0 flex-col overflow-hidden border-r border-[var(--color-warm-border)]">
      <div className="flex items-center gap-3 group-band border-t-0 px-4 py-2">
        {/* Status column titles never truncate. */}
        <span className="whitespace-nowrap group-band-label">
          {label}
        </span>
        <span className="ml-auto rounded-sm bg-surface-raised px-2 py-0.5 group-band-count">
          {count}
        </span>
      </div>
      <div className="min-h-[120px] flex-1 space-y-2 overflow-y-auto p-2">
        {count === 0 ? (
          <p className="py-8 text-center text-xs italic text-neutral-500">Empty</p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

interface BoardCardProps {
  /** Vehicle plate — rendered bold + mono. */
  plate: string;
  makeModel?: string | null;
  colour?: string | null;
  /** Category the vehicle sits in — labelled "Category" so it never reads as a status. */
  tag?: string | null;
  /** Contract plate this vehicle covers — rendered as "covers <plate>". */
  covers?: string | null;
  /** Cheap trailing meta (days-out / date). */
  meta?: ReactNode;
  /** Opens the vehicle's detail panel. */
  onOpen?: () => void;
}

function BoardCardBody({ plate, makeModel, colour, tag, covers, meta }: Omit<BoardCardProps, 'onOpen'>) {
  return (
    <>
      <span className="block whitespace-nowrap text-sm font-semibold tabular-nums text-ink">{plate}</span>
      {makeModel?.trim() && <span className="mt-0.5 block truncate text-xs text-neutral-600">{makeModel}</span>}
      {colour?.trim() && <span className="block truncate text-xs text-neutral-500">{colour}</span>}
      {(tag?.trim() || covers?.trim()) && (
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {tag?.trim() && (
            // flat-allow: chip — category tag
            <span className="inline-flex rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-600">
              <span className="mr-1 text-neutral-500">Category</span>{tag}
            </span>
          )}
          {covers?.trim() && (
            <span className="inline-flex rounded-sm bg-[var(--color-primary-50)] px-2 py-0.5 text-xs font-medium text-[var(--color-primary-dark)]">
              covers {covers}
            </span>
          )}
        </span>
      )}
      {meta && <span className="mt-1.5 block text-xs text-neutral-500">{meta}</span>}
    </>
  );
}

// flat-allow: tile — thin-bordered vehicle tile, no shadow
const CARD_CLASS = 'block w-full rounded-md border border-neutral-200 bg-surface-raised px-3 py-2 text-left';

/** A vehicle card; with `onOpen` the whole card opens the detail panel. */
export function BoardCard({ onOpen, ...body }: BoardCardProps) {
  if (!onOpen) {
    return <div className={CARD_CLASS}><BoardCardBody {...body} /></div>;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className={`${CARD_CLASS} interactive dashboard-touch hover:border-ink ${FOCUS_RING_INSET}`}
    >
      <BoardCardBody {...body} />
    </button>
  );
}
