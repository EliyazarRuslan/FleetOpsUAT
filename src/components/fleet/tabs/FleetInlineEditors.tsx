'use client';

import { useState, useCallback } from 'react';
import { toISODate } from '@/lib/dateField';
import { toDisplayDate } from './fleetListing.helpers';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

// Inline edit - single line
export function EditCell({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  // Detail-panel surface — always-visible box: white/bordered when editable,
  // grey when the role has no grant.
  if (disabled) return (
    <span aria-label={readOnlyFieldLabel(field)} title="Your role has no edit permission for this field" /* flat-allow: inline editor input */ className="flex min-h-8 w-full cursor-not-allowed items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-500">
      {value || <span className="text-neutral-500">-</span>}
    </span>
  );

  if (!editing) return (
    <button type="button" /* flat-allow: inline editor input */ className="interactive touch-hit flex min-h-8 w-full cursor-pointer items-center rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink" onClick={() => { setDraft(value); setEditing(true); }} aria-label={editFieldLabel(field)} title="Click to edit">
      {value || <span className="text-neutral-500">-</span>}
    </button>
  );
  return <input ref={(el) => { el?.focus(); }} aria-label={editFieldLabel(field)} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} /* flat-allow: inline editor input */ className="min-h-8 w-full rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />;
}

// Inline edit - date picker
export function EditDate({ label, value, rowId, field, onSave, disabled = false }: { label: string; value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);

  // Parse "25 Mar 2026" / "2 Sept 2026" → "2026-03-25" for input[type=date]
  const toISO = toISODate;

  if (disabled) return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <span aria-label={readOnlyFieldLabel(field)} title="Your role has no edit permission for this field" /* flat-allow: inline editor input */ className="mt-0.5 flex min-h-8 w-full cursor-not-allowed items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500">
        {value || <span className="text-neutral-500">-</span>}
      </span>
    </div>
  );

  if (!editing) return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <button type="button" /* flat-allow: inline editor input */ className="interactive touch-hit mt-0.5 flex min-h-8 w-full cursor-pointer items-center rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs text-neutral-700 hover:border-ink" onClick={() => setEditing(true)} aria-label={editFieldLabel(field)} title="Click to edit date">
        {value || <span className="text-neutral-500">-</span>}
      </button>
    </div>
  );

  return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <input
        ref={(el) => {
          if (!el) return;
          el.focus();
          try { el.showPicker?.(); } catch { /* showPicker needs a user gesture; focus suffices */ }
        }}
        type="date"
        aria-label={`Edit ${label}`}
        defaultValue={toISO(value)}
        onChange={(e) => {
          const formatted = toDisplayDate(e.target.value);
          if (formatted && formatted !== value) onSave(rowId, field, formatted);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        // flat-allow: inline editor input
        className="mt-0.5 w-full rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      />
    </div>
  );
}

// Inline edit - multi-line
export function EditArea({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  if (disabled) return (
    <span aria-label={readOnlyFieldLabel(field)} title="Your role has no edit permission for this field" /* flat-allow: inline editor input */ className="block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500">
      {value || <span className="text-neutral-500 italic">-</span>}
    </span>
  );

  if (!editing) return (
    <button type="button" /* flat-allow: inline editor input */ className="interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-ink" onClick={() => { setDraft(value); setEditing(true); }} aria-label={editFieldLabel(field)} title="Click to edit">
      {value || <span className="text-neutral-500 italic">-</span>}
    </button>
  );
  return <textarea ref={(el) => { el?.focus(); }} aria-label={editFieldLabel(field)} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} /* flat-allow: inline editor input */ className="w-full rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus resize-y" />;
}

// Read-only info cell
export function InfoCell({ label, value }: { label: string; value: unknown }) {
  const v = String(value ?? '');
  if (!v) return null;
  // Read-only value (edited in its own tab or computed) — plain text, no field
  // box, so it reads as non-interactive next to the editable fields.
  return (
    <div>
      <span className="label-th text-neutral-500">{label}</span>
      <div className="mt-1.5 min-h-8 w-full text-sm leading-[1.125rem] text-ink whitespace-pre-wrap break-words">{v}</div>
    </div>
  );
}
