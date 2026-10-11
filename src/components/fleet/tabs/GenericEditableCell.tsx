'use client';

import { useCallback, useState } from 'react';
import { toISODate } from '@/lib/dateField';
import GenericCellDisplay from './GenericCellDisplay';
import type { ColumnDef } from './genericFleetTypes';

type SaveFn = (id: string, key: string, val: string) => void;

const EDIT_INPUT = 'w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-sm outline-none focus:ring-1 focus:ring-amber-400';

function hasValue(column: ColumnDef, value: unknown): boolean {
  if (column.kind === 'cce') return true; // CceText draws its own "Unassigned"
  return String(value ?? '').trim() !== '';
}

/** The resting (not editing) value: formatted display or a muted dash. */
function Resting({ column, value }: { column: ColumnDef; value: unknown }) {
  return hasValue(column, value)
    ? <GenericCellDisplay column={column} value={value} />
    : <span className="text-neutral-300">—</span>;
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
        className="interactive -mx-1 inline-block max-w-full min-w-[2rem] cursor-pointer rounded px-1 text-left transition-colors hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => { setDraft(String(value ?? '')); setEditing(true); }}
        aria-label={`Edit ${column.label}`}
      >
        <Resting column={column} value={value} />
      </button>
    );
  }

  if (column.type === 'date') {
    return <DateEditor column={column} value={value} rowId={rowId} onSave={onSave} onDone={() => setEditing(false)} />;
  }

  if (column.type === 'select' && column.options) {
    return (
      <select ref={(el) => { el?.focus(); }} aria-label={`Edit ${column.label}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} className={EDIT_INPUT}>
        <option value="">—</option>
        {column.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
      </select>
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
