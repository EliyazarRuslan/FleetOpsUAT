'use client';

import { useState } from 'react';

// ISO date helpers — store at noon UTC so the calendar day is stable across
// the SG timezone in both the date-input prefill and the display formatter.
const toDateInput = (v: string | null) => (v ? new Date(v).toISOString().slice(0, 10) : '');
const toReadyIso = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toISOString() : null);

/** Inline-editable "Est. Ready" date cell. Commits on blur/Enter, cancels on Escape. */
export function EditableReadyDate({ value, onSave }: { value: string | null; onSave: (iso: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDateInput(value));

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit estimated ready date"
        title="Click to edit"
        className="interactive -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => { setDraft(toDateInput(value)); setEditing(true); }}
      >
        {value
          ? new Date(value).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })
          : <span className="text-neutral-300">—</span>}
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
      className="w-[8.5rem] rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}

/** Inline-editable "Next Job" text cell. Commits on blur/Enter, cancels on Escape. */
export function EditableNextJob({ value, onSave }: { value: string | null; onSave: (next: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => value ?? '');

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit next workshop job"
        title="Click to edit"
        className="interactive -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => { setDraft(value ?? ''); setEditing(true); }}
      >
        {value
          ? <span className="block max-w-[160px] truncate">{value}</span>
          : <span className="text-neutral-300">—</span>}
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
      className="w-[10rem] rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}
