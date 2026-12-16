'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useId } from 'react';
import type { ManagerColumn } from '@/hooks/useTableViews';

interface ColumnsPanelProps {
  columns: ManagerColumn[];
  onToggle: (key: string, visible: boolean) => void;
  onMove: (key: string, toIndex: number) => void;
}

const ARROW_UP = 'M4.5 15.75l7.5-7.5 7.5 7.5';
const ARROW_DOWN = 'M19.5 8.25l-7.5 7.5-7.5-7.5';

function MoveButton({ label, path, disabled, onClick }: { label: string; path: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn('interactive inline-flex size-9 items-center justify-center rounded-md text-neutral-500 hover:bg-muted-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
    >
      <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d={path} />
      </svg>
    </button>
  );
}

/** Show/hide and keyboard-accessible reorder. Locked (pinned) columns stay put and visible. */
export default function ColumnsPanel({ columns, onToggle, onMove }: ColumnsPanelProps) {
  const baseId = useId();
  const movable = columns.map((c, i) => ({ c, i })).filter(({ c }) => !c.locked);
  const firstMovable = movable[0]?.i ?? 0;
  const lastMovable = movable.at(-1)?.i ?? 0;
  const visibleData = columns.filter((c) => !c.locked && c.visible).length;

  return (
    <ul className="divide-y divide-[var(--color-warm-border)] rounded-lg border border-warm-border">
      {columns.map((col, i) => {
        const id = `${baseId}-col-${col.key}`;
        const lastVisible = col.visible && visibleData <= 1 && !col.locked;
        return (
          <li key={col.key} className="flex min-h-11 items-center gap-2 px-3">
            <input
              id={id}
              type="checkbox"
              checked={col.visible}
              disabled={!col.hideable || lastVisible}
              onChange={(e) => onToggle(col.key, e.target.checked)}
              className="size-4 accent-[var(--color-primary)] peer disabled:cursor-not-allowed"
            />
            <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm text-ink peer-disabled:cursor-not-allowed peer-disabled:text-disabled-fg">
              {col.label}
              {col.locked && <span className="ml-2 text-xs text-neutral-500">Fixed</span>}
            </label>
            {!col.locked && (
              <span className="flex shrink-0">
                <MoveButton label={`Move ${col.label} up`} path={ARROW_UP} disabled={i <= firstMovable} onClick={() => onMove(col.key, i - 1)} />
                <MoveButton label={`Move ${col.label} down`} path={ARROW_DOWN} disabled={i >= lastMovable} onClick={() => onMove(col.key, i + 1)} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
