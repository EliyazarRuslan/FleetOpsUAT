'use client';

import { useState } from 'react';
import { fmtDate } from '@/lib/format/date';
import { NO_EDIT_TITLE } from './poolTypes';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

/** Coerce a stored date value to a `yyyy-mm-dd` string for `<input type="date">`. */
function toDateInputValue(v: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export function EditCell({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <input .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(value);

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'flex min-h-8 w-full cursor-not-allowed items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500'
          : 'cursor-not-allowed rounded px-1 -mx-1 min-h-[20px] inline-block truncate max-w-full text-left text-neutral-500'}
      >
        {value || <span className="text-neutral-500">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        ref={(el) => { el?.focus(); }}
        aria-label={editFieldLabel(field)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { if (draft !== value) onSave(id, field, draft); setEditing(false); } if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'min-h-8 w-full rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'
          // flat-allow: input — inline edit control
          : 'h-6 w-full rounded border border-neutral-300 bg-surface-raised px-1.5 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        // flat-allow: input — inline edit control
        ? 'touch-hit interactive flex min-h-8 w-full cursor-pointer items-center rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink'
        : 'touch-hit cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 min-h-[20px] inline-block max-w-full text-left bg-transparent border-0'}
      onClick={() => setEditing(true)}
      title="Click to edit"
    >
      <span className={variant === 'box' ? undefined : 'block truncate'}>{value || <span className="text-neutral-500">-</span>}</span>
    </button>
  );
}

export function EditDate({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string | null; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  const toISO = toDateInputValue;
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <input type="date" .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(() => toISO(value));

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'flex min-h-8 w-full cursor-not-allowed items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500'
          : 'cursor-not-allowed rounded px-1 -mx-1 min-h-[20px] inline-block whitespace-nowrap tabular-nums text-left text-neutral-500'}
      >
        {value ? fmtDate(value) : <span className="text-neutral-500">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        type="date"
        ref={(el) => { el?.focus(); }}
        aria-label={editFieldLabel(field)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== toISO(value)) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { if (draft !== toISO(value)) onSave(id, field, draft); setEditing(false); } if (e.key === 'Escape') { setDraft(toISO(value)); setEditing(false); } }}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'min-h-8 w-full rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'
          // flat-allow: input — inline edit control
          : 'h-6 w-full rounded border border-neutral-300 bg-surface-raised px-1.5 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        // flat-allow: input — inline edit control
        ? 'touch-hit interactive flex min-h-8 w-full cursor-pointer items-center rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink'
        : 'touch-hit cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 min-h-[20px] inline-block whitespace-nowrap tabular-nums text-left bg-transparent border-0'}
      onClick={() => { setDraft(toISO(value)); setEditing(true); }}
      title="Click to edit date"
    >
      {value ? fmtDate(value) : <span className="text-neutral-500">-</span>}
    </button>
  );
}

export function EditArea({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <textarea .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(value);

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500'
          : 'block w-full cursor-not-allowed rounded px-1 -mx-1 text-xs text-neutral-500 whitespace-pre-wrap text-left'}
      >
        {value || <span className="text-neutral-500">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <textarea
        ref={(el) => { el?.focus(); }}
        aria-label={editFieldLabel(field)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className={variant === 'box'
          // flat-allow: input — inline edit control
          ? 'w-full min-h-[3.25rem] resize-y rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1.5 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'
          // flat-allow: input — inline edit control
          : 'w-full rounded border border-neutral-300 bg-surface-raised px-2 py-1.5 text-xs focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink min-h-[60px] resize-y'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        // flat-allow: input — inline edit control
        ? 'interactive block min-h-[3.25rem] w-full whitespace-pre-wrap break-words rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-ink'
        : 'dashboard-touch cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 text-xs text-neutral-700 whitespace-pre-wrap text-left bg-transparent border-0 w-full'}
      onClick={() => setEditing(true)}
      title="Click to edit"
    >
      {value || <span className="text-neutral-500">-</span>}
    </button>
  );
}
