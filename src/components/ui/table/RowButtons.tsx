import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { FOCUS_RING_INSET } from '../controlStates';

const BUTTON = cn('interactive touch-hit inline-flex min-w-0 items-center gap-1.5 rounded-md text-left', FOCUS_RING_INSET);

interface RowExpandButtonProps {
  expanded: boolean;
  onToggle: () => void;
  /** What the row is, e.g. the plate — read as "Show details for <label>". */
  label: string;
  /** id of the detail row this button reveals, when it has one. */
  controls?: string;
  /** Visible content beside the chevron (usually the plate). */
  children: ReactNode;
  className?: string;
}

/**
 * The keyboard/screen-reader control for a table row that expands in place:
 * a real button with aria-expanded and a chevron that turns when open. Put it
 * in the row's first cell and give the row `rowClickProps` for mouse users.
 */
export function RowExpandButton({ expanded, onToggle, label, controls, children, className }: RowExpandButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-label={`${expanded ? 'Hide' : 'Show'} details for ${label}`}
      className={cn(BUTTON, className)}
    >
      <svg className={cn('size-3 shrink-0 text-neutral-500 transition-transform', expanded && 'rotate-90')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
      {children}
    </button>
  );
}

interface RowOpenButtonProps {
  onOpen: () => void;
  /** What the row is, e.g. the plate — read as "Open details for <label>". */
  label: string;
  children: ReactNode;
  className?: string;
}

/**
 * The keyboard/screen-reader control for a table row that opens a drawer or
 * dialog (rather than expanding in place). No chevron: nothing expands here.
 * Pair it with `rowClickProps` on the row for mouse users.
 */
export function RowOpenButton({ onOpen, label, children, className }: RowOpenButtonProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`Open details for ${label}`}
      className={cn(BUTTON, 'hover:underline', className)}
    >
      {children}
    </button>
  );
}
