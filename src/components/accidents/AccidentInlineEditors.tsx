'use client';

import { useState } from 'react';
import Select from '@/components/ui/Select';
import { REPAIR_STATUS_OPTIONS } from '@/lib/accidentCases';
import type { AccidentEditableField, AccidentSave } from './types';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

/**
 * Inline editors for the Accident tables — same click-to-edit idiom as the
 * Vehicle Availability register (amber affordance, Enter commits, Esc cancels),
 * typed to the accident PATCH whitelist.
 */

interface EditorProps {
  row: { id: string };
  onSave: AccidentSave;
}

/**
 * Repair-status pill select (Remarks column). Choosing "Repair done" moves
 * the case to Accident Repair Done → Repair Completed server-side; choosing
 * "Repair not done" on a completed case reopens it. Legacy free-text remark
 * values are kept selectable so they stay visible until changed.
 */
const NO_EDIT_TITLE = 'Your role has no edit permission for this field';

export function RepairStatusSelect({ row, value, onSave, disabled = false }: EditorProps & { value: string | null; disabled?: boolean }) {
  const current = value?.trim() ?? '';
  const options: string[] = [...REPAIR_STATUS_OPTIONS];
  if (current && !options.some((o) => o.toLowerCase() === current.toLowerCase())) options.unshift(current);
  const selected = options.find((o) => o.toLowerCase() === current.toLowerCase()) ?? '';

  return (
    // The menu is portaled; stop its clicks bubbling (through React) to the row, which would open the drawer.
    <span className="block min-w-[8rem] max-w-[11rem]" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <span title={disabled ? NO_EDIT_TITLE : undefined}>
        <Select
          aria-label="Repair status"
          selectSize="compact"
          value={selected}
          disabled={disabled}
          placeholder="—"
          options={options.map((o) => ({ value: o, label: o }))}
          onChange={(e) => {
            const next = e.target.value;
            if (next && next !== current) onSave(row.id, 'remarks', next);
          }}
        />
      </span>
    </span>
  );
}

/** Click-to-edit single-line cell. */
export function EditCell({
  row,
  field,
  value,
  onSave,
  className = '',
  variant = 'inline',
  disabled = false,
}: EditorProps & { field: AccidentEditableField; value: string | null; className?: string; variant?: 'inline' | 'box'; disabled?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const current = value?.trim() ?? '';

  const commit = () => {
    if (draft.trim() !== current) onSave(row.id, field, draft.trim());
    setEditing(false);
  };

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? `flex min-h-8 w-full cursor-not-allowed items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500 ${className}`
          : `inline-block cursor-not-allowed rounded px-1 py-0.5 text-left text-neutral-500 ${className}`}
      >
        {current || <span className="text-neutral-500">—</span>}
      </span>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDraft(current);
          setEditing(true);
        }}
        className={variant === 'box'
          ? `touch-hit interactive flex min-h-8 w-full cursor-pointer items-center rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink ${className}`
          : `touch-hit interactive -mx-1 inline-block min-w-[1.5rem] rounded px-1 py-0.5 text-left hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${className}`}
        aria-label={editFieldLabel(field)}
        title="Click to edit"
      >
        {current || <span className="text-neutral-500">—</span>}
      </button>
    );
  }

  return (
    <input
      ref={(el) => el?.focus()}
      aria-label={editFieldLabel(field)}
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setEditing(false);
      }}
      className="w-full min-w-[6rem] rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    />
  );
}

