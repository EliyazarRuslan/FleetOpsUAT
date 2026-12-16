'use client';

import type { RowReorder } from '../../_lib/useRunOrder';

interface ReorderHandleProps {
  plate: string;
  reorder: RowReorder;
  /** Why reordering is off right now (column sort, filter, permission). */
  disabledReason: string | null;
  /** id of the panel's screen-reader instructions. */
  helpId: string;
  /** Mobile cards get a full 44px touch target. */
  // flat-allow: 'card' is a size name, not a class
  size?: 'row' | 'card';
}

function GripIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

const SIZE = {
  row: 'h-8 w-9',
  card: 'min-h-11 w-10',
} as const;

/**
 * Run-order cue + grip for one job. Always shows the job's position in the
 * slot's shared order; when reordering is available the grip lifts the row
 * (drag, or Space/Enter then arrow keys), otherwise it explains why not.
 */
export default function ReorderHandle({ plate, reorder, disabledReason, helpId, size = 'row' }: ReorderHandleProps) {
  const number = <span className="tabular-nums">{reorder.position}</span>;
  if (!reorder.events) {
    return (
      <span
        title={disabledReason ?? undefined}
        className={`inline-flex items-center justify-center gap-0.5 text-xs text-neutral-500 ${SIZE[size]}`}
      >
        <span className="sr-only">Run order position </span>
        {number}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-reorder-handle={reorder.id}
      aria-label={`Reorder ${plate}`}
      aria-describedby={helpId}
      aria-pressed={reorder.lifted}
      title="Drag to change the run order"
      {...reorder.events}
      className={`interactive touch-hit group inline-flex touch-none select-none items-center justify-center gap-0.5 rounded-md text-xs text-neutral-500 hover:bg-neutral-100 hover:text-ink ${reorder.lifted ? 'cursor-grabbing bg-[var(--color-primary-100)] text-ink' : 'cursor-grab'} ${SIZE[size]}`}
    >
      <GripIcon className="size-3.5 shrink-0 text-neutral-500 group-hover:text-ink" />
      {number}
    </button>
  );
}
