'use client';

import type { ReactNode } from 'react';

/**
 * Read-only kanban board primitives for the Vehicle Availability & Replacement
 * module. Reuses the Command Center KanbanBoard visual language (column shell,
 * charcoal/gold header band matching the table group bands, card treatment) but
 * carries no drag/drop — status mutations have cascade side effects, so the
 * board is presentation-only in v1.
 */

/** Horizontally scrollable column track. */
export function BoardScroller({ children }: { children: ReactNode }) {
  return <div className="flex gap-3 overflow-x-auto pb-3">{children}</div>;
}

/** A single status column with a charcoal/gold header band + count. */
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
    <section className="flex w-72 shrink-0 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[var(--color-surface)]/60">
      <div className="flex items-center gap-3 border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-4 py-2.5">
        <span className="truncate text-[13px] font-bold uppercase tracking-[0.14em] text-[var(--color-primary)]">
          {label}
        </span>
        <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-neutral-200">
          {count}
        </span>
      </div>
      <div className="min-h-[120px] flex-1 space-y-2 overflow-y-auto p-2">
        {count === 0 ? (
          <p className="py-8 text-center text-xs italic text-neutral-400">Empty</p>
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
  /** Short chip (allocation / category). */
  tag?: string | null;
  /** Contract plate this vehicle covers — rendered as "covers <plate>". */
  covers?: string | null;
  /** Cheap trailing meta (days-out / date). */
  meta?: ReactNode;
}

/** Non-interactive card; subtle hover only (board is read-only in v1). */
export function BoardCard({ plate, makeModel, colour, tag, covers, meta }: BoardCardProps) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 transition-shadow hover:shadow-md">
      <p className="truncate font-mono text-sm font-bold text-charcoal">{plate}</p>
      {makeModel?.trim() && <p className="mt-0.5 truncate text-xs text-neutral-600">{makeModel}</p>}
      {colour?.trim() && <p className="truncate text-[11px] text-neutral-400">{colour}</p>}
      {(tag?.trim() || covers?.trim()) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {tag?.trim() && (
            <span className="inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
              {tag}
            </span>
          )}
          {covers?.trim() && (
            <span className="inline-flex rounded-full bg-[var(--color-primary-50)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-primary-dark)]">
              covers {covers}
            </span>
          )}
        </div>
      )}
      {meta && <div className="mt-1.5 text-[11px] text-neutral-500">{meta}</div>}
    </div>
  );
}
