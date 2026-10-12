'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import KanbanCard from './kanban/KanbanCard';
import KanbanColumnHead from './kanban/KanbanColumnHead';
import { DRAG_MIME, SOURCE_MIME, type KanbanColumn } from './kanban/types';

type MoveArgs = { jobId: string; sourceKey: string; targetKey: string };

interface ColumnProps {
  col: KanbanColumn;
  collapsed: boolean;
  onToggle: () => void;
  dragOver: string | null;
  setDragOver: (key: string | null) => void;
  dragging: string | null;
  setDragging: (id: string | null) => void;
  onCardClick?: (jobId: string) => void;
  onMove?: (args: MoveArgs) => void;
  bodyClassName: string;
}

/** Column body: scrolls on its own; `bounded` caps it to the viewport so a long lane never pushes the board's scrollbar off screen. */
const BODY_BOUNDED = 'max-h-[min(70dvh,40rem)]';

function Column({ col, collapsed, onToggle, dragOver, setDragOver, dragging, setDragging, onCardClick, onMove, bodyClassName }: ColumnProps) {
  const getFresh = useFreshRegistry();
  // A column ACCEPTS drops whenever it has a dropKey; `draggable` controls
  // only whether its own cards can be dragged OUT (e.g. Breakdown).
  const canDrop = Boolean(col.dropKey);
  const dropActive = canDrop && dragOver === col.key;
  const cardDraggable = canDrop && col.draggable !== false;
  const endDrag = () => { setDragging(null); setDragOver(null); };
  return (
    <section
      onDragOver={(e) => {
        if (!canDrop) return;
        // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- DataTransfer.types is a tiny (~1-3 entry) read-only list recreated by the browser per drag event; a Set would be rebuilt each event and cost more than the scan
        if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOver !== col.key) setDragOver(col.key);
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(null); }}
      onDrop={(e) => {
        if (!canDrop) return;
        e.preventDefault();
        const jobId = e.dataTransfer.getData(DRAG_MIME);
        const sourceKey = e.dataTransfer.getData(SOURCE_MIME);
        endDrag();
        if (jobId && col.dropKey && sourceKey !== col.dropKey) onMove?.({ jobId, sourceKey, targetKey: col.dropKey });
      }}
      className={`flex w-72 shrink-0 flex-col overflow-hidden rounded-lg border bg-[var(--color-surface)]/60 transition-colors ${
        dropActive ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/40' : 'border-neutral-200'
      } ${collapsed ? 'min-h-[44px]' : 'min-h-[200px]'}`}
    >
      <KanbanColumnHead label={col.label} count={col.booked ?? col.jobs.length} maxSlots={col.maxSlots} collapsed={collapsed} onToggle={onToggle} />
      {!collapsed && (
        <div className={`flex-1 space-y-2 overflow-y-auto overscroll-contain p-2 ${bodyClassName}`}>
          {col.jobs.length === 0 ? (
            <EmptyState compact bare title="No jobs" />
          ) : (
            col.jobs.map((j) => (
              <KanbanCard
                key={j.id}
                job={j}
                columnLabel={col.label}
                sourceKey={col.dropKey}
                draggable={cardDraggable}
                dragging={dragging === j.id}
                glow={glowClass(getFresh(col.tone === 'breakdown' ? 'breakdown' : 'detailing', j.id))}
                onClick={onCardClick}
                onDragStart={setDragging}
                onDragEnd={endDrag}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}

export default function KanbanBoard({
  columns,
  onCardClick,
  onMove,
  bounded = false,
}: {
  columns: KanbanColumn[];
  onCardClick?: (jobId: string) => void;
  /** Called when a card is dropped into another column. */
  onMove?: (args: MoveArgs) => void;
  /**
   * Cap each column body to the viewport (it scrolls internally) and leave
   * horizontal scrolling to the caller's wrapper (e.g. a sticky scrollbar).
   */
  bounded?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const toggle = (key: string) => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  return (
    <div className={bounded ? 'flex w-max gap-3 p-3' : 'flex gap-3 overflow-x-auto pb-3'}>
      {columns.map((col) => (
        <Column
          key={col.key}
          col={col}
          collapsed={Boolean(collapsed[col.key])}
          onToggle={() => toggle(col.key)}
          dragOver={dragOver}
          setDragOver={setDragOver}
          dragging={dragging}
          setDragging={setDragging}
          onCardClick={onCardClick}
          onMove={onMove}
          bodyClassName={bounded ? BODY_BOUNDED : ''}
        />
      ))}
    </div>
  );
}
