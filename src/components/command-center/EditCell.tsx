'use client';

import { useCallback, useState } from 'react';

export interface EditCellProps {
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
}

/**
 * EditCell — single-line inline edit affordance used in Command Center
 * slot tables. Click the button to swap into an <input/>; commits on blur
 * or Enter, cancels on Escape.
 *
 * Extracted from command-center/page.tsx (ISS-013). Preserves previous
 * behavior — the only changes are:
 *   - `text-[10px]/[11px]` → `text-xs` (token-aligned)
 *   - `.interactive` utility for consistent focus ring
 *   - `focus-visible:ring-2` on the active input
 */
export default function EditCell({ value, jobId, field, onSave }: EditCellProps) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry below
  const [draft, setDraft] = useState(value);

  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(jobId, field, draft.trim());
    setEditing(false);
  }, [draft, value, jobId, field, onSave]);

  if (!editing) {
    return (
      <button
        type="button"
        aria-label={`Edit ${field}`}
        className="interactive inline-block min-w-[1.5rem] -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
        title="Click to edit"
      >
        {value || <span className="text-neutral-300">-</span>}
      </button>
    );
  }

  return (
    <input
      ref={(el) => { el?.focus(); }}
      aria-label={`Edit ${field}`}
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
      className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}
