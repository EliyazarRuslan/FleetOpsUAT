'use client';

import { useState, useCallback } from 'react';
import { toISODate } from '@/lib/dateField';
import { FLEET_MISSING_TOKENS, fmtDisplayDate, isMissing } from '@/lib/display';
import { MissingValue } from '@/components/ui/record/RecordField';
import { toDisplayDate } from './fleetListing.helpers';

/**
 * Read-state text for a fleet editor. Display only — the editors keep
 * comparing and saving the raw `value`. `#N/A` (legacy Excel lookup error in
 * fc_fleet_listing) reads as missing; its source stays in the tooltip.
 */
function Shown({ value, date = false }: { value: string; date?: boolean }) {
  if (isMissing(value, FLEET_MISSING_TOKENS)) return <MissingValue source={value.trim() || undefined} />;
  return <>{date ? fmtDisplayDate(value) : value}</>;
}

const WRAP = 'min-w-0 break-words [overflow-wrap:anywhere]';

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
    <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className={`flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-500 ${WRAP}`}>
      <Shown value={value} />
    </span>
  );

  if (!editing) return (
    <button type="button" className={`interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs hover:border-ink ${WRAP}`} onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      <Shown value={value} />
    </button>
  );
  return <input ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="min-h-8 w-full rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

// Inline edit - date picker
export function EditDate({ label, value, rowId, field, onSave, disabled = false, showLabel = true }: { label: string; value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; /** false when a RecordField already renders the label. */ showLabel?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);

  // Parse "25 Mar 2026" / "2 Sept 2026" → "2026-03-25" for input[type=date]
  const toISO = toISODate;

  if (disabled) return (
    <div>
      {showLabel && <span className="text-xs text-neutral-500">{label}</span>}
      <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="mt-0.5 flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs tabular-nums text-neutral-500">
        <Shown value={value} date />
      </span>
    </div>
  );

  if (!editing) return (
    <div>
      {showLabel && <span className="text-xs text-neutral-500">{label}</span>}
      <button type="button" className="interactive mt-0.5 flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1 text-left text-xs tabular-nums text-neutral-700 hover:border-ink" onClick={() => setEditing(true)} aria-label={`Edit ${field}`} title="Click to edit date">
        <Shown value={value} date />
      </button>
    </div>
  );

  return (
    <div>
      {showLabel && <span className="text-xs text-neutral-500">{label}</span>}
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
        className="mt-0.5 w-full rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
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
    <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500">
      <Shown value={value} />
    </span>
  );

  if (!editing) return (
    <button type="button" className="interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-ink" onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      <Shown value={value} />
    </button>
  );
  return <textarea ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} className="w-full rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}
