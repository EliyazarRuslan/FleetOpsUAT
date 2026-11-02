'use client';

import { useState } from 'react';
import { isRepairDoneRemark, REPAIR_STATUS_OPTIONS } from '@/lib/accidentCases';
import type { AccidentEditableField, AccidentSave } from './types';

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
  const done = isRepairDoneRemark(current);
  const toneClasses = done
    ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
    : 'bg-neutral-100 text-neutral-600';
  const options: string[] = [...REPAIR_STATUS_OPTIONS];
  if (current && !options.some((o) => o.toLowerCase() === current.toLowerCase())) options.unshift(current);

  return (
    <select
      value={current}
      aria-label="Repair status"
      disabled={disabled}
      title={disabled ? NO_EDIT_TITLE : undefined}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value;
        if (next && next !== current) onSave(row.id, 'remarks', next);
      }}
      className={`h-6 w-full max-w-[11rem] rounded-lg border-0 px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${toneClasses}`}
    >
      {!current && <option value="">—</option>}
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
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
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? `flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500 ${className}`
          : `inline-block cursor-not-allowed rounded px-1 py-0.5 text-left text-neutral-500 ${className}`}
      >
        {current || <span className="text-neutral-300">—</span>}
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
          ? `interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink ${className}`
          : `interactive -mx-1 inline-block min-w-[1.5rem] rounded px-1 py-0.5 text-left hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${className}`}
        aria-label={`Edit ${field}`}
        title="Click to edit"
      >
        {current || <span className="text-neutral-300">—</span>}
      </button>
    );
  }

  return (
    <input
      ref={(el) => el?.focus()}
      aria-label={`Edit ${field}`}
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setEditing(false);
      }}
      className="w-full min-w-[6rem] rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    />
  );
}

/** Click-to-edit date cell — native picker, stores ISO yyyy-mm-dd. */
export function EditDate({
  row,
  field,
  value,
  onSave,
  display,
  className = '',
  variant = 'inline',
  disabled = false,
}: EditorProps & { field: AccidentEditableField; value: string | null; display: string; className?: string; variant?: 'inline' | 'box'; disabled?: boolean }) {
  const [editing, setEditing] = useState(false);
  const current = value?.trim() ?? '';
  const iso = /^\d{4}-\d{2}-\d{2}/.test(current) ? current.slice(0, 10) : '';

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? `flex min-h-8 w-full cursor-not-allowed items-center whitespace-nowrap rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500 ${className}`
          : `inline-block cursor-not-allowed whitespace-nowrap rounded px-1 py-0.5 text-left text-neutral-500 ${className}`}
      >
        {display !== '—' ? display : <span className="text-neutral-300">—</span>}
      </span>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
        className={variant === 'box'
          ? `interactive flex min-h-8 w-full cursor-pointer items-center whitespace-nowrap rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink ${className}`
          : `interactive -mx-1 inline-block min-w-[1.5rem] whitespace-nowrap rounded px-1 py-0.5 text-left hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${className}`}
        aria-label={`Edit ${field}`}
        title="Click to edit date"
      >
        {display !== '—' ? display : <span className="text-neutral-300">—</span>}
      </button>
    );
  }

  return (
    <input
      ref={(el) => {
        if (!el) return;
        el.focus();
        try {
          el.showPicker?.();
        } catch {
          /* showPicker needs a user gesture; focus suffices */
        }
      }}
      type="date"
      aria-label={`Edit ${field}`}
      defaultValue={iso}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value;
        if (next && next !== iso) onSave(row.id, field, next);
        setEditing(false);
      }}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setEditing(false);
      }}
      className="w-full min-w-[7.5rem] rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    />
  );
}

/** Multi-line editor for remarks-style fields. */
export function EditArea({
  row,
  field,
  value,
  onSave,
  variant = 'inline',
  disabled = false,
}: EditorProps & { field: AccidentEditableField; value: string | null; variant?: 'inline' | 'box'; disabled?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const current = value ?? '';

  const commit = () => {
    if (draft.trim() !== current.trim()) onSave(row.id, field, draft.trim());
    setEditing(false);
  };

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? 'block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500'
          : 'block cursor-not-allowed whitespace-pre-wrap break-words rounded px-1 py-0.5 text-left text-xs text-neutral-500'}
      >
        {current || <span className="italic text-neutral-300">-</span>}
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
          ? 'interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-ink'
          : 'interactive min-h-[1.2rem] w-full whitespace-pre-wrap break-words rounded px-1 py-0.5 text-left text-xs text-neutral-700 transition-colors hover:bg-[var(--status-warning-bg)] hover:text-[var(--status-warning-fg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400'}
        aria-label={`Edit ${field}`}
        title="Click to edit"
      >
        {current || <span className="italic text-neutral-300">-</span>}
      </button>
    );
  }

  return (
    <textarea
      ref={(el) => el?.focus()}
      aria-label={`Edit ${field}`}
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setEditing(false);
      }}
      rows={2}
      className="w-full resize-y rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    />
  );
}
