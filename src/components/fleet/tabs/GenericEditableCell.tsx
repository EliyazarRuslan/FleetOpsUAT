'use client';

import { FOCUS_RING_INSET } from '@/components/ui/controlStates';
import { useCallback, useState } from 'react';
import { toISODate } from '@/lib/dateField';
import Select from '@/components/ui/Select';
import GenericCellDisplay from './GenericCellDisplay';
import type { ColumnDef } from './genericFleetTypes';

type SaveFn = (id: string, key: string, val: string) => void;

// flat-allow: inline editor input
const EDIT_INPUT = `w-full rounded border border-[var(--color-primary)] bg-surface-raised px-1 py-0.5 text-sm ${FOCUS_RING_INSET}`;

/** Edit affordance: a pencil that appears on row hover / keyboard focus. */
function PencilIcon() {
  return (
    <svg className="size-3 shrink-0 text-neutral-500 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 group-focus-visible:opacity-100" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
    </svg>
  );
}

function hasValue(column: ColumnDef, value: unknown): boolean {
  if (column.kind === 'cce') return true; // CceText draws its own "Unassigned"
  return String(value ?? '').trim() !== '';
}

/** The resting (not editing) value: formatted display or a muted dash. */
function Resting({ column, value, interactive }: { column: ColumnDef; value: unknown; interactive?: boolean }) {
  return hasValue(column, value)
    ? <GenericCellDisplay interactive={interactive} column={column} value={value} />
    : <span className="text-neutral-500">—</span>;
}

function DateEditor({ column, value, rowId, onSave, onDone }: { column: ColumnDef; value: unknown; rowId: string; onSave: SaveFn; onDone: () => void }) {
  return (
    <input
      ref={(el) => {
        if (!el) return;
        el.focus();
        try { el.showPicker?.(); } catch { /* showPicker needs a user gesture; focus suffices */ }
      }}
      type="date"
      aria-label={`Edit ${column.label}`}
      defaultValue={toISODate(value)}
      onChange={(e) => {
        const iso = e.target.value;
        if (iso !== toISODate(value)) onSave(rowId, column.key, iso);
        onDone();
      }}
      onBlur={onDone}
      className={EDIT_INPUT}
    />
  );
}

/** Inline edit cell for a generic fleet tab: click to edit, Enter/blur saves, Escape cancels. */
export default function GenericEditableCell({ value, column, rowId, onSave, disabled = false }: {
  value: unknown;
  column: ColumnDef;
  rowId: string;
  onSave: SaveFn;
  disabled?: boolean;
}) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(String(value ?? ''));

  const commit = useCallback(() => {
    const trimmed = draft.trim();
    if (trimmed !== String(value ?? '').trim()) onSave(rowId, column.key, trimmed);
    setEditing(false);
  }, [draft, value, rowId, column.key, onSave]);

  const cancel = useCallback(() => {
    setDraft(String(value ?? ''));
    setEditing(false);
  }, [value]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') cancel();
    if (e.key === 'Enter') commit();
  };

  if (disabled) {
    return (
      <span
        aria-label={`${column.label} (read-only)`}
        title="Your role has no edit permission for this field"
        className="inline-block max-w-full min-w-[2rem] cursor-not-allowed text-left text-neutral-500"
      >
        <Resting column={column} value={value} />
      </span>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        className="group interactive touch-hit -mx-1 inline-flex max-w-full min-w-[2rem] cursor-pointer items-center gap-1 rounded px-1 text-left transition-colors hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        onClick={() => { setDraft(String(value ?? '')); setEditing(true); }}
        aria-label={`Edit ${column.label}`}
        title="Click to edit"
      >
        <span className="min-w-0"><Resting interactive={false} column={column} value={value} /></span>
        <PencilIcon />
      </button>
    );
  }

  if (column.type === 'date') {
    return <DateEditor column={column} value={value} rowId={rowId} onSave={onSave} onDone={() => setEditing(false)} />;
  }

  if (column.type === 'select' && column.options) {
    const current = String(value ?? '');
    return (
      <Select
        aria-label={`Edit ${column.label}`}
        selectSize="compact"
        value={current}
        options={[{ value: '', label: '—' }, ...column.options.map((opt) => ({ value: opt, label: opt }))]}
        onChange={(e) => {
          if (e.target.value !== current) onSave(rowId, column.key, e.target.value);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <input
      ref={(el) => { el?.focus(); }}
      type={column.type === 'number' ? 'number' : 'text'}
      aria-label={`Edit ${column.label}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={EDIT_INPUT}
    />
  );
}
