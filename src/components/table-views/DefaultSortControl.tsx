'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import { FOCUS_RING } from '@/components/ui/controlStates';
import { useId } from 'react';
import type { ViewSort } from '@/lib/tableViews/schema';

interface DefaultSortControlProps {
  columns: Array<{ key: string; label: string }>;
  value: ViewSort;
  onChange: (next: ViewSort) => void;
}

const SELECT = `h-11 w-full min-w-0 rounded-md border border-warm-border bg-surface-raised px-3 text-sm text-ink ${FOCUS_RING}`;

/**
 * The view's default sort for tables whose header sort is per panel. Every
 * panel starts from it when a view is applied; re-sorting a panel is a
 * session-only tweak that is never saved.
 */
export default function DefaultSortControl({ columns, value, onChange }: DefaultSortControlProps) {
  const id = useId();
  return (
    <fieldset>
      <legend className="label-th mb-2">Default sort</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label htmlFor={`${id}-col`} className="sr-only">Default sort column</label>
        <select
          id={`${id}-col`}
          value={value?.key ?? ''}
          onChange={(e) => onChange(e.target.value ? { key: e.target.value, dir: value?.dir ?? 'asc' } : null)}
          className={SELECT}
        >
          <option value="">Board order</option>
          {columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <label htmlFor={`${id}-dir`} className="sr-only">Default sort direction</label>
        <FieldShell locked={!value}>
          <select
            id={`${id}-dir`}
            value={value?.dir ?? 'asc'}
            disabled={!value}
            onChange={(e) => value && onChange({ key: value.key, dir: e.target.value === 'desc' ? 'desc' : 'asc' })}
            className={`${SELECT} disabled:appearance-none disabled:pr-9 disabled:cursor-default disabled:bg-muted-bg disabled:text-ink`}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </FieldShell>
      </div>
      <p className="mt-2 text-xs text-neutral-500">Column header sorts are temporary; set the default sort here.</p>
    </fieldset>
  );
}
