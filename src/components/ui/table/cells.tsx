'use client';

import { fmtNumber } from '@/lib/format/number';
import { useEffect, useId, useRef, useState } from 'react';
import { FOCUS_RING_INSET } from '../controlStates';
import { cn } from '@/lib/utils';

/** Plate / vehicle number: never wraps, never truncates, tabular digits. */
export function PlateCell({ plate, className }: { plate: string | null | undefined; className?: string }) {
  return <span className={cn('whitespace-nowrap font-medium tabular-nums text-ink', className)}>{plate || '—'}</span>;
}

/** Job refs and IDs: body font, tabular digits, one line. */
export function RefCell({ value, className }: { value: string | number | null | undefined; className?: string }) {
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{value ?? '—'}</span>;
}

// The top layer keeps the tooltip clear of clipped cells and scroll containers.
function showTooltip(element: HTMLSpanElement | null) {
  if (element?.showPopover && !element.matches(':popover-open')) {
    element.popover = 'manual';
    element.showPopover();
  }
}

const TRUNCATE = 'block max-w-[16rem] truncate [@media(pointer:coarse)]:whitespace-normal [@media(pointer:coarse)]:wrap-anywhere';

function ClippedText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [overflow, setOverflow] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const cell = ref.current;
    if (!cell) return;
    const measure = () => {
      const clipped = cell.scrollWidth > cell.clientWidth;
      setOverflow(clipped);
      if (!clipped) setOpen(false);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(cell);
    return () => observer.disconnect();
  }, [text, className]);

  useEffect(() => {
    if (!open) return;
    // Run before the dialog's document capture listener, including for hover
    // tooltips where focus is still on another control.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [open]);

  return (
    <span
      className="cell-tooltip-scope block min-w-0"
      onMouseLeave={() => { if (document.activeElement !== ref.current) setOpen(false); }}
    >
      <span
        ref={ref}
        className={cn(TRUNCATE, overflow && FOCUS_RING_INSET, open && 'cell-tooltip-anchor', className)}
        tabIndex={overflow ? 0 : undefined}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(overflow)}
        onFocus={() => setOpen(overflow)}
        onBlur={() => setOpen(false)}
      >
        {text}
      </span>
      {open && (
        <span
          ref={showTooltip}
          id={id}
          role="tooltip"
          className="cell-tooltip fixed z-[80] max-h-[50vh] max-w-[min(24rem,90vw)] overflow-auto rounded-md bg-surface-overlay px-3 py-2 text-left text-sm whitespace-normal wrap-anywhere text-ink shadow-[var(--shadow-raised)]"
        >
          {text}
        </span>
      )}
    </span>
  );
}

/** Long text wraps on touch. IDs and plates always stay whole. */
export function TruncCell({ text, className, nowrap, interactive = true }: {
  text: string | null | undefined;
  className?: string;
  nowrap?: boolean;
  /** Set to false when the surrounding button or link owns focus. */
  interactive?: boolean;
}) {
  if (!text) return <span className="text-decor">—</span>;
  if (nowrap) return <span className={cn(className, 'whitespace-nowrap')}>{text}</span>;
  if (!interactive) return <span className={cn(TRUNCATE, className)} title={text}>{text}</span>;
  return <ClippedText text={text} className={className} />;
}

/** Light group row inside a table body: thin dividers, no dark bar. */
export function TableGroupRow({ colSpan, label, count, children }: { colSpan: number; label: string; count?: number; children?: React.ReactNode }) {
  return (
    <tr>
      <th
        scope="colgroup"
        colSpan={colSpan}
        className="border-y border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-1.5 text-left text-xs font-semibold text-neutral-600"
      >
        <span className="inline-flex items-center gap-2">
          {label}
          {count != null && <span className="font-normal tabular-nums text-neutral-500">{fmtNumber(count)}</span>}
          {children}
        </span>
      </th>
    </tr>
  );
}
