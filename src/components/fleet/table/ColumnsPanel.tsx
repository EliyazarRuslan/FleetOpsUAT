'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';

interface ColumnsPanelProps {
  id: string;
  columns: ReadonlyArray<{ key: string; label: string }>;
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onReset: () => void;
}

/** Inline "Columns" chooser under the toolbar (never clipped by the card). */
export default function ColumnsPanel({ id, columns, hidden, onToggle, onReset }: ColumnsPanelProps) {
  return (
    <fieldset id={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-100 bg-[var(--color-muted-bg)] px-4 py-2">
      <legend className="sr-only">Visible columns</legend>
      {columns.map((col) => (
        <label key={col.key} className="flex cursor-pointer items-center gap-1.5 text-xs text-neutral-700">
          <input
            type="checkbox"
            checked={!hidden.has(col.key)}
            onChange={() => onToggle(col.key)}
            className="size-3.5 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-ink"
          />
          {col.label}
        </label>
      ))}
      <button
        type="button"
        onClick={onReset}
        disabled={hidden.size === 0}
        className={cn('interactive touch-hit ml-auto rounded text-xs font-semibold text-[var(--color-primary-accessible)] hover:underline disabled:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
      >
        Show all
      </button>
    </fieldset>
  );
}
