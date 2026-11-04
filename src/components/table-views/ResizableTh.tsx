'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ResolvedColumn } from '@/lib/tableViews/types';
import { clearWidthPreview, writeWidthPreview } from '@/lib/tableViews/widthVars';

const KEY_STEP = 10;
const KEY_STEP_LARGE = 50;
const DRAG_THRESHOLD = 2;

interface ResizableThProps {
  column: ResolvedColumn;
  /** Sum of the visible column widths (px), for the live table-width preview. */
  tableWidth: number;
  /** Commit a width (pointer up / key step). */
  onResize: (key: string, width: number) => void;
  onResetWidth: (key: string) => void;
  ariaSort?: 'ascending' | 'descending' | 'none';
  className?: string;
  /** Header content, e.g. the table's own sort button. */
  children: ReactNode;
}

const clamp = (w: number, col: ResolvedColumn) => Math.min(col.maxWidth, Math.max(col.minWidth, Math.round(w)));

/**
 * Header cell with a resize separator beside (never inside) the sort button,
 * so a drag cannot sort. Width comes from the table's nonced class via
 * `fc-cw-{index}`; while dragging, only validated px custom properties are
 * written to the table through the CSSOM, then removed once React commits.
 */
export default function ResizableTh({
  column, tableWidth, onResize, onResetWidth, ariaSort, className = '', children,
}: ResizableThProps) {
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const previewTable = useRef<HTMLTableElement | null>(null);

  // The committed class now carries the width: drop the preview properties.
  useLayoutEffect(() => {
    if (!previewTable.current) return;
    clearWidthPreview(previewTable.current, column.index);
    previewTable.current = null;
  }, [column.width, column.index]);

  useEffect(() => () => cleanupRef.current?.(), []);

  const onPointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const table = handle.closest('table');
    const startX = event.clientX;
    const start = column.width;
    const others = tableWidth - start;
    let latest = start;
    let moved = false;
    let raf = 0;

    try { handle.setPointerCapture(event.pointerId); } catch { /* capture unsupported: window listeners still work */ }
    document.documentElement.classList.add('fc-is-resizing');
    setDragging(true);

    const paint = () => {
      raf = 0;
      writeWidthPreview(table, column.index, latest, others + latest);
    };
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      moved = true;
      latest = clamp(start + dx, column);
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const finish = (commit: boolean) => {
      cleanup();
      if (commit && moved) {
        // Swallow the click that follows the drag so it cannot reach a sort control.
        const swallow = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
        previewTable.current = table;
        if (latest === column.width) {
          clearWidthPreview(table, column.index);
          previewTable.current = null;
        } else {
          onResize(column.key, latest);
        }
      } else {
        clearWidthPreview(table, column.index);
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      finish(false);
    };
    const cleanup = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      try { handle.releasePointerCapture(event.pointerId); } catch { /* already released */ }
      document.documentElement.classList.remove('fc-is-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      cleanupRef.current = null;
      setDragging(false);
    };

    cleanupRef.current?.();
    cleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = column.width - step;
    else if (event.key === 'ArrowRight') next = column.width + step;
    else if (event.key === 'Home') next = column.minWidth;
    else if (event.key === 'End') next = column.maxWidth;
    else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onResetWidth(column.key);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = clamp(next, column);
    if (clamped !== column.width) onResize(column.key, clamped);
  };

  return (
    <th className={`fc-cw-${column.index} ${className}`.trim()} aria-sort={ariaSort}>
      {children}
      {column.resizable && (
        <span
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Resize ${column.label} column`}
          aria-valuenow={column.width}
          aria-valuemin={column.minWidth}
          aria-valuemax={column.maxWidth}
          aria-valuetext={`${column.width} pixels`}
          title="Drag to resize. Double-click to reset."
          data-dragging={dragging ? 'true' : undefined}
          className="fc-resize-handle"
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => { e.stopPropagation(); onResetWidth(column.key); }}
        />
      )}
    </th>
  );
}
