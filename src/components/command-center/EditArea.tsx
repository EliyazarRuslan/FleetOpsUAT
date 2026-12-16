'use client';

import { useCallback, useState } from 'react';
import { MissingValue } from '@/components/ui/record/RecordField';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

export interface EditAreaProps {
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
  /** 'inline' (default) for dense tables; 'box' = visible input outline. */
  variant?: 'inline' | 'box';
  /** Role has no edit grant for this field — grey out, non-interactive. */
  disabled?: boolean;
}

/**
 * EditArea — multi-line inline edit affordance used for job scope / remarks
 * cells. Click to swap into a <textarea/>; commits on blur, cancels on
 * Escape (Enter inserts a newline).
 *
 * Extracted from command-center/page.tsx (ISS-013). Token-aligned: all
 * `text-3xs/[11px]` replaced with `text-xs`, `.interactive` applied for
 * consistent focus ring, and explicit `focus-visible:ring-2` on the textarea.
 */
export default function EditArea({ value, jobId, field, onSave, variant = 'inline', disabled = false }: EditAreaProps) {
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
          ? 'block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-md border border-[var(--color-control-border)] bg-neutral-100 px-3 py-2 text-sm text-neutral-500'
          : 'block cursor-not-allowed whitespace-pre-wrap break-words rounded px-1 py-0.5 text-xs text-neutral-500'}
      >
        {value || <MissingValue />}
      </span>
    );
  }

  if (!editing) {
    if (variant === 'box') {
      return (
        <button
          type="button"
          aria-label={editFieldLabel(field)}
          // flat-allow: field control
          className="interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-2 text-left text-sm text-neutral-700 hover:border-ink"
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
      <button
        type="button"
        aria-label={editFieldLabel(field)}
        // react-doctor-disable-next-line react-doctor/no-gray-on-colored-background -- neutral-700 is the default-state color; on hover text shifts to the --status-warning fg/bg pair
        className="interactive touch-hit w-full min-h-[1.2rem] cursor-pointer rounded px-1 py-0.5 text-left text-xs text-neutral-700 hover:text-[var(--status-warning-fg)] whitespace-pre-wrap break-words transition-colors hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)]"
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
    <textarea
      ref={(el) => { el?.focus(); }}
      aria-label={editFieldLabel(field)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
      rows={3}
      // flat-allow: textarea control
      className="w-full resize-y rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    />
  );
}
