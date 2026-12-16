'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { DRAG_MIME, SOURCE_MIME, type KanbanJob } from './types';

interface KanbanCardProps {
  job: KanbanJob;
  columnLabel: string;
  /** Drop key of the column, written into the drag payload. */
  sourceKey?: string;
  draggable: boolean;
  dragging: boolean;
  glow: string;
  onClick?: (jobId: string) => void;
  onDragStart: (jobId: string) => void;
  onDragEnd: () => void;
}

function DragHandle() {
  return (
    <span aria-hidden className="pointer-events-none absolute right-2 top-1.5 text-neutral-300 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100">
      <svg className="size-3" fill="currentColor" viewBox="0 0 16 16">
        <path d="M7 2h2v2H7zM7 6h2v2H7zM7 10h2v2H7zM7 14h2v2H7z M4 2h2v2H4zM4 6h2v2H4zM4 10h2v2H4zM4 14h2v2H4z" />
      </svg>
    </span>
  );
}

/** One job card: plate + status, company, scope, Job PIC and replacement. */
export default function KanbanCard({ job: j, columnLabel, sourceKey, draggable, dragging, glow, onClick, onDragStart, onDragEnd }: KanbanCardProps) {
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable || !sourceKey) return;
        e.dataTransfer.setData(DRAG_MIME, j.id);
        e.dataTransfer.setData(SOURCE_MIME, sourceKey);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(j.id);
      }}
      onDragEnd={onDragEnd}
      // polish-allow:disabled-fade Dragging dims the source card.
      className={`group relative ${dragging ? 'opacity-40' : ''} ${glow}`}
    >
      <button
        type="button"
        onClick={() => onClick?.(j.id)}
        aria-label={`${j.vehicleNumber || 'Unknown vehicle'}${j.company ? ` — ${j.company}` : ''} (${columnLabel})`}
        // flat-allow: kanban tile — draggable tiles keep a 1px border and small radius, no shadow
        className="interactive w-full rounded-md border border-neutral-200 bg-surface-raised px-3 py-2 text-left transition-colors hover:border-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="whitespace-nowrap text-sm font-medium tabular-nums text-ink">{j.vehicleNumber || '—'}</p>
          <StatusBadge status={j.status} size="sm" />
        </div>
        {j.company && <p className="mt-1 truncate text-xs text-neutral-600" title={j.company}>{j.company}</p>}
        {j.jobScope && <p className="mt-0.5 truncate text-xs text-neutral-500" title={j.jobScope}>{j.jobScope}</p>}
        {(j.jobPic || j.replacementVehicle) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
            {j.jobPic && <span>{j.jobPic}</span>}
            {j.replacementVehicle && <span className="tabular-nums">Repl · {j.replacementVehicle}</span>}
          </div>
        )}
      </button>
      {draggable && <DragHandle />}
    </div>
  );
}
