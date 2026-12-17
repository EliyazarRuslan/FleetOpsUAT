'use client';

import { useState } from 'react';
import { MissingValue } from '@/components/ui/record/RecordField';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

export interface TimeCellProps {
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
  /** 'inline' (default) for dense tables; 'box' = visible input outline. */
  variant?: 'inline' | 'box';
  /** Role has no edit grant for this field — grey out, non-interactive. */
  disabled?: boolean;
}

/** Loose parse of legacy free-text times ("0930hrs", "9.30am", "09:30") into HH:MM for the picker. */
function toHHMM(raw: string): string {
  const v = raw.trim();
  if (/^\d{2}:\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[:.]?(\d{2})?\s*(am|pm|hrs?)?/i);
  if (!m || !m[1]) return '';
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const suffix = (m[3] ?? '').toLowerCase();
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * TimeCell — inline time-only editor for Command Center slot tables. Mirrors
 * EditCell's click-to-edit affordance but swaps the free-text input for a
 * native time picker; commits HH:MM on change/blur, Escape cancels. Legacy
 * free-text values ("0930hrs - 1000hrs") still display until re-picked.
 */
export default function TimeCell({ value, jobId, field, onSave, variant = 'inline', disabled = false }: TimeCellProps) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);

  if (disabled) {
    return (
      <span
        aria-label={readOnlyFieldLabel(field)}
        title="Your role has no edit permission for this field"
        className={variant === 'box'
          // flat-allow: read-only field control
          ? 'flex min-h-9 w-full cursor-not-allowed items-center rounded-md border border-[var(--color-control-border)] bg-neutral-100 px-3 py-1.5 text-sm tabular-nums text-neutral-500'
          : 'inline-block cursor-not-allowed rounded px-1 text-xs tabular-nums text-neutral-500'}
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
          ? 'touch-hit interactive flex min-h-9 w-full cursor-pointer items-center rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-1.5 text-left text-sm tabular-nums hover:border-ink'
          : 'touch-hit interactive inline-block min-w-[1.5rem] -mx-1 cursor-pointer rounded px-1 text-left text-xs tabular-nums hover:bg-[var(--status-warning-bg)] hover:outline hover:outline-1 hover:outline-[var(--status-warning-border)]'}
        onClick={() => setEditing(true)}
        title="Click to pick a time"
      >
        {value || <MissingValue />}
      </button>
    );
  }

  return (
    <input
      ref={(el) => { el?.focus(); }}
      type="time"
      aria-label={editFieldLabel(field)}
      defaultValue={toHHMM(value)}
      onBlur={(e) => {
        const v = e.target.value;
        if (v && v !== value) onSave(jobId, field, v);
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setEditing(false);
      }}
      // flat-allow: input control
      className="rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    />
  );
}
