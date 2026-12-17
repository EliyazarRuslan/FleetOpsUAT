'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { fmtDate } from '@/lib/format/date';
import { RANGE_PRESETS, isCustomRangeInvalid, type RangePresetId, type RangeSelection } from '../_lib/range';

interface RangeChipsProps {
  value: RangeSelection;
  onChange: (next: RangeSelection) => void;
}

const CHIP_BASE =
  // flat-allow: range chips keep their frame
  'interactive shrink-0 rounded-md border px-3 py-1.5 text-sm font-medium';

/** Preset windows plus a custom from/to popover, both feeding the `since` bound. */
export default function RangeChips({ value, onChange }: RangeChipsProps) {
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: value.from, to: value.to });
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const custom = value.preset === 'custom';
  const draftSelection: RangeSelection = { preset: 'custom', from: draft.from, to: draft.to };
  const draftInvalid = isCustomRangeInvalid(draftSelection);

  function pickPreset(preset: RangePresetId) {
    onChange({ preset, from: '', to: '' });
  }

  function applyCustom() {
    if (draftInvalid || (!draft.from && !draft.to)) return;
    onChange(draftSelection);
    setOpen(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="label-th shrink-0">Range</span>

      {RANGE_PRESETS.map((preset) => {
        const active = value.preset === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={active}
            onClick={() => pickPreset(preset.id)}
            className={cn('dashboard-touch',
              CHIP_BASE,
              active
                ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)] text-ink'
                : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:bg-[var(--color-muted-bg)]',
            )}
          >
            {preset.label}
          </button>
        );
      })}

      <div ref={popoverRef} className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          onClick={() => {
            setDraft({ from: value.from, to: value.to });
            setOpen((previous) => !previous);
          }}
          className={cn('dashboard-touch',
            CHIP_BASE,
            custom
              ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)] text-ink'
              : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:bg-[var(--color-muted-bg)]',
          )}
        >
          {custom ? `${fmtDate(value.from, '…')} – ${fmtDate(value.to, 'now')}` : 'Custom'}
        </button>

        {/* An inline popover, not a modal — it doesn't trap focus or block the
            page, so it takes group semantics rather than dialog ones. */}
        {open && (
          <div
            role="group"
            aria-label="Custom date range"
            // flat-allow: popover shell floats over the page
            className="relative z-30 mt-2 w-64 max-w-full rounded-lg border border-[var(--color-warm-border)] bg-surface-raised p-4 shadow-lg sm:absolute sm:right-0 sm:top-full"
          >
            <div className="space-y-3">
              <div>
                <label htmlFor={`${fieldId}-from`} className="label-th block">
                  From
                </label>
                <input
                  id={`${fieldId}-from`}
                  type="date"
                  value={draft.from}
                  onChange={(event) => setDraft((previous) => ({ ...previous, from: event.target.value }))}
                  // flat-allow: date input
                  className="mt-1 h-9 w-full rounded-md border border-[var(--color-warm-border)] px-2 text-sm text-ink"
                />
              </div>
              <div>
                <label htmlFor={`${fieldId}-to`} className="label-th block">
                  To
                </label>
                <input
                  id={`${fieldId}-to`}
                  type="date"
                  value={draft.to}
                  onChange={(event) => setDraft((previous) => ({ ...previous, to: event.target.value }))}
                  // flat-allow: date input
                  className="mt-1 h-9 w-full rounded-md border border-[var(--color-warm-border)] px-2 text-sm text-ink"
                />
              </div>

              {draftInvalid && (
                <p role="alert" className="text-xs text-[var(--status-danger-fg)]">
                  The start date is after the end date.
                </p>
              )}

              <button
                type="button"
                onClick={applyCustom}
                disabled={draftInvalid || (!draft.from && !draft.to)}
                className={`interactive dashboard-touch h-9 w-full rounded-md bg-[var(--color-primary)] text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)] ${DISABLED_CONTROL}`}
              >
                Apply range
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
