'use client';

import { useCallback, useState } from 'react';

export interface EditAreaProps {
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
}

/**
 * EditArea — multi-line inline edit affordance used for job scope / remarks
 * cells. Click to swap into a <textarea/>; commits on blur, cancels on
 * Escape (Enter inserts a newline).
 *
 * Extracted from command-center/page.tsx (ISS-013). Token-aligned: all
 * `text-[10px]/[11px]` replaced with `text-xs`, `.interactive` applied for
 * consistent focus ring, and explicit `focus-visible:ring-2` on the textarea.
 */
export default function EditArea({ value, jobId, field, onSave }: EditAreaProps) {
  const [editing, setEditing] = useState(false);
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
        className="interactive w-full min-h-[1.2rem] cursor-pointer rounded px-1 py-0.5 text-left text-xs text-neutral-700 whitespace-pre-wrap break-words transition-colors hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
        title="Click to edit"
      >
        {value || <span className="italic text-neutral-300">—</span>}
      </button>
    );
  }

  return (
    <textarea
      autoFocus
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
      className="w-full resize-y rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}
