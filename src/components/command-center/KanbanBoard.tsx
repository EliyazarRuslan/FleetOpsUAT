'use client';

import { useState } from 'react';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';

interface KanbanJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  jobPic: string | null;
  status: string;
  taskStatus?: string | null;
  replacementVehicle?: string | null;
}

interface KanbanColumn {
  key: string;
  label: string;
  tone: 'slot' | 'waitlist' | 'breakdown' | 'neutral';
  /** Drop-target identifier sent to onMove when a card is dropped here. */
  dropKey?: string;
  /** Set false to disable drag/drop on this column entirely. */
  draggable?: boolean;
  maxSlots?: number;
  jobs: KanbanJob[];
}

// GBCR: all column headers render on charcoal with gold accent border,
// matching slot section headers. Tone reserved for future accent use.
const TONE_HEADER: Record<KanbanColumn['tone'], string> = {
  slot: 'bg-[var(--color-band-bg)] text-[var(--color-band-fg)] border-[var(--color-primary)]',
  waitlist: 'bg-[var(--color-band-bg)] text-[var(--color-band-fg)] border-[var(--color-primary)]',
  breakdown: 'bg-[var(--color-band-bg)] text-[var(--color-band-fg)] border-[var(--color-primary)]',
  neutral: 'bg-[var(--color-band-bg)] text-[var(--color-band-fg)] border-[var(--color-primary)]',
};

const STATUS_TONE_CLASS: Record<string, string> = {
  PENDING: 'bg-neutral-100 text-neutral-600',
  IN_PROGRESS: 'bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]',
  COMPLETED: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  CANCELLED: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};

const DRAG_MIME = 'application/x-detailing-id';

export default function KanbanBoard({
  columns,
  onCardClick,
  onMove,
}: {
  columns: KanbanColumn[];
  onCardClick?: (jobId: string) => void;
  /** Called when a card is dropped into another column. */
  onMove?: (args: { jobId: string; sourceKey: string; targetKey: string }) => void;
}) {
  const getFresh = useFreshRegistry();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  function toggle(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {columns.map((col) => {
        const isCollapsed = !!collapsed[col.key];
        // A column ACCEPTS drops whenever it has a dropKey; `draggable`
        // controls only whether its own cards can be dragged OUT (e.g. the
        // Breakdown column renders external entities that can't move here).
        const canDrop = Boolean(col.dropKey);
        const dropActive = canDrop && dragOver === col.key;

        return (
          <section
            key={col.key}
            onDragOver={(e) => {
              if (!canDrop) return;
              // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- DataTransfer.types is a tiny (~1-3 entry) read-only list recreated by the browser per drag event; a Set would be rebuilt each event and cost more than the scan
              if (e.dataTransfer.types.includes(DRAG_MIME)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOver !== col.key) setDragOver(col.key);
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDragOver(null);
            }}
            onDrop={(e) => {
              if (!canDrop) return;
              e.preventDefault();
              const jobId = e.dataTransfer.getData(DRAG_MIME);
              const sourceKey = e.dataTransfer.getData('text/x-source-key');
              setDragOver(null);
              setDragging(null);
              if (jobId && col.dropKey && sourceKey !== col.dropKey) {
                onMove?.({ jobId, sourceKey, targetKey: col.dropKey });
              }
            }}
            className={`flex w-72 shrink-0 flex-col overflow-hidden rounded-lg border bg-[var(--color-surface)]/60 transition-colors ${
              dropActive ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/40' : 'border-neutral-200'
            } ${isCollapsed ? 'min-h-[56px]' : 'min-h-[200px]'}`}
          >
            <button
              type="button"
              onClick={() => toggle(col.key)}
              aria-expanded={!isCollapsed}
              className={`interactive flex items-center justify-between gap-2 border-b-[3px] px-3 py-2 text-left ${TONE_HEADER[col.tone]}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <svg
                  className={`size-3.5 shrink-0 transition-transform ${isCollapsed ? '' : 'rotate-90'}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
                <h3 className="font-display text-sm font-semibold tracking-tight truncate">
                  {col.label}
                </h3>
                {col.maxSlots && (
                  <span className="font-mono text-xs opacity-80">
                    {col.jobs.length}/{col.maxSlots}
                  </span>
                )}
              </div>
              <span className="rounded-full bg-neutral-200 px-2 py-0.5 font-mono text-xs font-bold tabular-nums">
                {col.jobs.length}
              </span>
            </button>

            {!isCollapsed && (
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {col.jobs.length === 0 ? (
                  <p className="py-6 text-center text-xs italic text-neutral-400">
                    No jobs
                  </p>
                ) : (
                  col.jobs.map((j) => {
                    const glow = glowClass(getFresh(col.tone === 'breakdown' ? 'breakdown' : 'detailing', j.id));
                    const statusCls = STATUS_TONE_CLASS[j.status] ?? 'bg-neutral-100 text-neutral-500';
                    const isDragging = dragging === j.id;
                    const cardDraggable = canDrop && col.draggable !== false;
                    return (
                      <div
                        key={j.id}
                        draggable={cardDraggable}
                        onDragStart={(e) => {
                          if (!cardDraggable || !col.dropKey) return;
                          e.dataTransfer.setData(DRAG_MIME, j.id);
                          e.dataTransfer.setData('text/x-source-key', col.dropKey);
                          e.dataTransfer.effectAllowed = 'move';
                          setDragging(j.id);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setDragOver(null);
                        }}
                        className={`group relative ${isDragging ? 'opacity-40' : ''} ${glow}`}
                      >
                        <button
                          type="button"
                          onClick={() => onCardClick?.(j.id)}
                          aria-label={`${j.vehicleNumber || 'Unknown vehicle'}${j.company ? ` — ${j.company}` : ''} (${col.label})`}
                          className="interactive w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-left transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-mono text-sm font-bold text-charcoal truncate">
                              {j.vehicleNumber || '—'}
                            </p>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-3xs font-semibold uppercase tracking-label ${statusCls}`}>
                              {j.status}
                            </span>
                          </div>
                          {j.company && (
                            <p className="mt-1 truncate text-xs text-neutral-600">{j.company}</p>
                          )}
                          {j.jobScope && (
                            <p className="mt-0.5 truncate text-xs text-neutral-400">{j.jobScope}</p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-neutral-500">
                            {j.jobPic && (
                              <span className="inline-flex items-center gap-1">
                                <span className="size-1.5 rounded-full bg-[var(--color-primary)]" />
                                {j.jobPic}
                              </span>
                            )}
                            {j.replacementVehicle && (
                              <span className="font-mono">Repl · {j.replacementVehicle}</span>
                            )}
                          </div>
                        </button>
                        {cardDraggable && (
                          <span
                            aria-hidden
                            className="pointer-events-none absolute right-2 top-1.5 text-neutral-300 opacity-0 transition-opacity group-hover:opacity-100"
                          >
                            <svg className="size-3" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M7 2h2v2H7zM7 6h2v2H7zM7 10h2v2H7zM7 14h2v2H7z M4 2h2v2H4zM4 6h2v2H4zM4 10h2v2H4zM4 14h2v2H4z" />
                            </svg>
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
