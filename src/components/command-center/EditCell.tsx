'use client';

import { useCallback, useState } from 'react';
import { MissingValue } from '@/components/ui/record/RecordField';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

export interface EditCellProps {
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
  /** 'inline' (default) = quiet text that highlights on hover, for dense
   *  slot tables. 'box' = always-visible input outline, for detail panels. */
  variant?: 'inline' | 'box';
  /** Role has no edit grant for this field — grey out, non-interactive. */
  disabled?: boolean;
}

/**
 * EditCell — single-line inline edit affordance used in Command Center
 * slot tables. Click the button to swap into an <input/>; commits on blur
 * or Enter, cancels on Escape.
 *
 * Extracted from command-center/page.tsx (ISS-013). Preserves previous
 * behavior — the only changes are:
 *   - `text-3xs/[11px]` → `text-xs` (token-aligned)
 *   - `.interactive` utility for consistent focus ring
 *   - `focus-visible:ring-2` on the active input
 */
export default function EditCell({ value, jobId, field, onSave, variant = 'inline', disabled = false }: EditCellProps) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry below
  const [draft, setDraft] = useState(value);

  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(jobId, field, draft.trim());
    setEditing(false);
  }, [draft, value, jobId, field, onSave]);

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title="Your role has no edit permission for this field"
        className={variant === 'box'
          // flat-allow: read-only field control
          ? 'flex min-h-9 w-full min-w-0 cursor-not-allowed items-center break-words rounded-md border border-[var(--color-control-border)] bg-neutral-100 px-3 py-1.5 text-sm text-neutral-500 [overflow-wrap:anywhere]'
          : 'inline-block cursor-not-allowed rounded px-1 text-xs text-neutral-500'}
      >
        {value || <MissingValue />}
      </span>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        aria-label={editFieldLabel(field)}
        className={variant === 'box'
          // flat-allow: field control
          ? 'touch-hit interactive flex min-h-9 w-full min-w-0 cursor-pointer items-center break-words rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-1.5 text-left text-sm hover:border-ink [overflow-wrap:anywhere]'
          : 'touch-hit interactive inline-block min-w-[1.5rem] -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)]'}
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
        title="Click to edit"
      >
        {value || <MissingValue />}
      </button>
    );
  }

  return (
    <input
      ref={(el) => { el?.focus(); }}
      aria-label={editFieldLabel(field)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
      className={variant === 'box'
        // flat-allow: input control
        ? 'flex min-h-9 w-full rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
        // flat-allow: input control
        : 'w-full rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'}
    />
  );
}
