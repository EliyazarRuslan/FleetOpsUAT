'use client';

import { useState } from 'react';
import { fmtDate } from '@/lib/format/date';
import { toDateInput, toReadyIso } from './readyDate';

/** Always-visible edit affordance: dashed underline + pencil, so the cell reads as editable before hover. */
const EDIT_TRIGGER =
  'interactive group -mx-1 inline-flex max-w-full cursor-pointer items-center gap-1 rounded px-1 text-left text-xs hover:bg-[var(--color-primary-50)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink';

function PencilIcon() {
  return (
    <svg className="size-3 shrink-0 text-neutral-500 group-hover:text-ink" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.86 4.49l2.65 2.65M4 20l4.5-1 10.3-10.3a1.87 1.87 0 00-2.65-2.65L5.85 16.35 4 20z" />
    </svg>
  );
}

function EmptyPrompt({ text }: { text: string }) {
  return <span className="text-neutral-500 underline decoration-dashed underline-offset-2">{text}</span>;
}

/** Inline-editable "Est. ready" date cell. Commits on blur/Enter, cancels on Escape. */
export function EditableReadyDate({ value, onSave }: { value: string | null; onSave: (iso: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDateInput(value));

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit estimated ready date"
        title="Edit estimated ready date"
        className={`dashboard-touch ${EDIT_TRIGGER}`}
        onClick={() => { setDraft(toDateInput(value)); setEditing(true); }}
      >
        {value
          ? <span className="whitespace-nowrap tabular-nums text-neutral-700 underline decoration-dashed decoration-neutral-300 underline-offset-2">{fmtDate(value)}</span>
          : <EmptyPrompt text="Set date" />}
        <PencilIcon />
      </button>
    );
  }

  const commit = () => {
    if (draft !== toDateInput(value)) onSave(toReadyIso(draft));
    setEditing(false);
  };

  return (
    <input
      type="date"
      aria-label="Edit estimated ready date"
      ref={(el) => el?.focus()}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { setDraft(toDateInput(value)); setEditing(false); }
      }}
      className="w-[8.5rem] rounded border border-[var(--color-primary)] bg-surface-raised px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ink"
    />
  );
}

const NEXT_JOB_TRUNCATE = 'max-w-[8rem] xl:max-w-[10rem]';

/** Inline-editable "Next job" text cell. Commits on blur/Enter, cancels on Escape.
 *  `truncateClass` caps the shown text (full value in the title tooltip). */
export function EditableNextJob({ value, onSave, truncateClass = NEXT_JOB_TRUNCATE }: { value: string | null; onSave: (next: string | null) => void; truncateClass?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => value ?? '');

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit next workshop job"
        title={value ? `Edit next workshop job: ${value}` : 'Add next workshop job'}
        className={`dashboard-touch ${EDIT_TRIGGER}`}
        onClick={() => { setDraft(value ?? ''); setEditing(true); }}
      >
        {value
          ? <span className={`block truncate ${truncateClass} text-neutral-700 underline decoration-dashed decoration-neutral-300 underline-offset-2`}>{value}</span>
          : <EmptyPrompt text="Add" />}
        <PencilIcon />
      </button>
    );
  }

  const commit = () => {
    const next = draft.trim();
    if (next !== (value ?? '')) onSave(next || null);
    setEditing(false);
  };

  return (
    <input
      type="text"
      maxLength={255}
      aria-label="Edit next workshop job"
      ref={(el) => el?.focus()}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { setDraft(value ?? ''); setEditing(false); }
      }}
      className="w-[10rem] rounded border border-[var(--color-primary)] bg-surface-raised px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ink"
    />
  );
}
