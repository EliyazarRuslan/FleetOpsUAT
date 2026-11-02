'use client';

import { SEMANTIC_TONE_CLASSES } from '@/components/ui/statusTones';
import { useState } from 'react';
import type { StatusTone } from '@/components/ui/StatusBadge';
import { AVAILABILITY_STATUS_OPTIONS, availabilityStatusTone } from '@/lib/availabilityStatus';
import type { AvailabilityEditableField, AvailabilitySave } from './types';

interface EditorProps {
  row: { id: number };
  onSave: AvailabilitySave;
}

/** Tone → tinted pill classes (same consolidation as the Replacement Pool select). */
const TONE_SELECT_COLORS: Partial<Record<StatusTone, string>> = {
  ...SEMANTIC_TONE_CLASSES,
  neutral: 'bg-neutral-100 text-neutral-600',
};

/**
 * Always-visible status select styled as a tone-tinted pill — mirrors the
 * Replacement Pool status column. Staged via onSave; persisted on SaveBar flush.
 */
export function StatusSelect({ row, value, onSave, disabled = false }: EditorProps & { value: string | null; disabled?: boolean }) {
  const current = value?.trim() ?? '';
  const toneClasses =
    (current ? TONE_SELECT_COLORS[availabilityStatusTone(current)] : undefined) ?? 'bg-neutral-100 text-neutral-600';

  return (
    <select
      value={current}
      aria-label="Edit status"
      disabled={disabled}
      title={disabled ? 'Your role has no edit permission for this field' : undefined}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value;
        if (next && next !== current) onSave(row.id, 'status', next);
      }}
      className={`h-6 w-full max-w-[12rem] rounded-lg border-0 px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${toneClasses}`}
    >
      {!current && <option value="">—</option>}
      {AVAILABILITY_STATUS_OPTIONS.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}

/**
 * Always-visible category select — assigns the vehicle to a grouped section.
 * Permanent select box (matches the status pill treatment, neutral styling).
 */
export function CategorySelect({ row, value, options, onSave, disabled = false }: EditorProps & { value: string | null; options: string[]; disabled?: boolean }) {
  const current = value?.trim() ?? '';
  const merged = current && !options.includes(current) ? [current, ...options] : options;

  return (
    <select
      value={current}
      aria-label="Assign category"
      disabled={disabled}
      title={disabled ? 'Your role has no edit permission for this field' : undefined}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value;
        if (next && next !== current) onSave(row.id, 'category', next);
      }}
      className="h-6 w-full max-w-[13rem] rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {!current && <option value="">Unassigned</option>}
      {merged.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/** Always-visible single-line editor (permanent input box, matches CategorySelect styling). */
export function TextInput({
  row,
  field,
  value,
  onSave,
  ariaLabel,
  disabled = false,
}: EditorProps & { field: AvailabilityEditableField; value: string | null; ariaLabel: string; disabled?: boolean }) {
  const current = value?.trim() ?? '';

  return (
    <input
      key={`${row.id}:${current}`}
      type="text"
      defaultValue={current}
      aria-label={ariaLabel}
      disabled={disabled}
      title={disabled ? 'Your role has no edit permission for this field' : undefined}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        const next = e.target.value.trim();
        if (next !== current) onSave(row.id, field, next);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          (e.target as HTMLInputElement).value = current;
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="h-6 w-full max-w-[13rem] rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
}

/** Click-to-edit single-line table cell (fleet-listing EditCell idiom — dense tables stay readable). */
export function EditCell({
  row,
  field,
  value,
  onSave,
  className = '',
  disabled = false,
  variant = 'inline',
}: EditorProps & { field: AvailabilityEditableField; value: string | null; className?: string; disabled?: boolean; variant?: 'inline' | 'box' }) {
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
        title="Your role has no edit permission for this field"
        className={variant === 'box'
          ? `flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500 ${className}`
          : `-mx-1 inline-block min-w-[1.5rem] cursor-not-allowed rounded px-1 py-0.5 text-left text-neutral-500 ${className}`}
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

/**
 * Click-to-edit date cell — shows the formatted date, opens a native date
 * picker on click, stores ISO yyyy-mm-dd (the register's date-text convention).
 */
export function EditDate({
  row,
  field,
  value,
  onSave,
  display,
  className = '',
  disabled = false,
  variant = 'inline',
}: EditorProps & { field: AvailabilityEditableField; value: string | null; display: string; className?: string; disabled?: boolean; variant?: 'inline' | 'box' }) {
  const [editing, setEditing] = useState(false);
  const current = value?.trim() ?? '';
  const iso = /^\d{4}-\d{2}-\d{2}/.test(current) ? current.slice(0, 10) : '';

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title="Your role has no edit permission for this field"
        className={variant === 'box'
          ? `flex min-h-8 w-full cursor-not-allowed items-center whitespace-nowrap rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500 ${className}`
          : `-mx-1 inline-block min-w-[1.5rem] cursor-not-allowed whitespace-nowrap rounded px-1 py-0.5 text-left text-neutral-500 ${className}`}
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
        const next = e.target.value; // yyyy-mm-dd or ''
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

/** Multi-line remarks editor (matches the fleet-listing EditArea idiom). */
export function RemarksArea({ row, value, onSave, disabled = false, variant = 'inline' }: EditorProps & { value: string | null; disabled?: boolean; variant?: 'inline' | 'box' }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const current = value ?? '';

  const commit = () => {
    if (draft.trim() !== current.trim()) onSave(row.id, 'remarks', draft.trim());
    setEditing(false);
  };

  if (disabled) {
    return (
      <span
        aria-label="remarks (read-only)"
        title="Your role has no edit permission for this field"
        className={variant === 'box'
          ? 'block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500'
          : 'block min-h-[1.2rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded px-1 py-0.5 text-left text-xs text-neutral-500'}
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
          ? 'interactive block min-h-[3.25rem] w-full whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-ink'
          : 'interactive min-h-[1.2rem] w-full whitespace-pre-wrap break-words rounded px-1 py-0.5 text-left text-xs text-neutral-700 transition-colors hover:bg-[var(--status-warning-bg)] hover:text-[var(--status-warning-fg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400'}
        aria-label="Edit remarks"
        title="Click to edit remarks"
      >
        {current || <span className="italic text-neutral-300">-</span>}
      </button>
    );
  }

  return (
    <textarea
      ref={(el) => el?.focus()}
      aria-label="Edit remarks"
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
