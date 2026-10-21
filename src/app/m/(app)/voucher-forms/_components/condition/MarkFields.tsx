'use client';

import { cn } from '@/lib/utils';
import { DAMAGE_TYPES, SEVERITIES, type DamageType, type Severity } from '@/lib/vehicleCondition/types';
import { DAMAGE_LABEL, SEVERITY_LABEL } from './markModel';

const chip = (on: boolean) =>
  cn(
    'interactive min-h-11 rounded-full border px-3 text-mobile-support font-semibold transition-colors motion-reduce:transition-none',
    on
      ? 'border-charcoal bg-charcoal text-white'
      : 'border-[var(--color-warm-border)] bg-white text-charcoal hover:border-[var(--color-neutral-400)]',
  );

/** Damage type as single-choice chips (radio semantics, 44 px targets). */
export function DamageTypeChips({ value, onChange, labelId }: { value: DamageType; onChange: (t: DamageType) => void; labelId: string }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
      {DAMAGE_TYPES.map((t, i) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={t === value}
          data-autofocus={i === 0 ? true : undefined}
          onClick={() => onChange(t)}
          className={chip(t === value)}
        >
          {DAMAGE_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

const SEVERITY_ON: Readonly<Record<Severity, string>> = {
  MINOR: 'border-[var(--color-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  MAJOR: 'border-[var(--status-danger-fg)] bg-[var(--color-danger)] text-white',
};

const SEVERITY_HINT: Readonly<Record<Severity, string>> = {
  MINOR: 'Amber pin',
  MAJOR: 'Red pin · photo needed',
};

/** Minor / Major as a two-up segmented control; colour matches the pin it makes. */
export function SeverityToggle({ value, onChange, labelId }: { value: Severity; onChange: (s: Severity) => void; labelId: string }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-2 gap-2">
      {SEVERITIES.map((s) => {
        const on = s === value;
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(s)}
            className={cn(
              'interactive flex min-h-14 flex-col items-start justify-center rounded-lg border-2 px-4 text-left transition-colors motion-reduce:transition-none',
              on ? SEVERITY_ON[s] : 'border-[var(--color-warm-border)] bg-white text-charcoal',
            )}
          >
            <span className="text-mobile-body font-semibold">{SEVERITY_LABEL[s]}</span>
            <span className={cn('text-mobile-label', on ? 'opacity-90' : 'text-neutral-600')}>{SEVERITY_HINT[s]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Free-text note with a live character counter (limit from LIMITS.NOTE_MAX). */
export function NoteField({ id, value, max, onChange }: { id: string; value: string; max: number; onChange: (v: string) => void }) {
  const left = max - value.length;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="label-section text-neutral-600">
          Note <span className="font-normal normal-case tracking-normal text-neutral-500">(optional)</span>
        </label>
        <span id={`${id}-count`} className={cn('font-mono text-mobile-label tabular-nums', left < 30 ? 'text-[var(--status-warning-fg)]' : 'text-neutral-500')}>
          {value.length}/{max}
        </span>
      </div>
      <textarea
        id={id}
        value={value}
        maxLength={max}
        rows={2}
        aria-describedby={`${id}-count`}
        onChange={(e) => onChange(e.target.value.slice(0, max))}
        placeholder="e.g. 10 cm scratch below the handle"
        className="w-full resize-none rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-2 text-mobile-body text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
      />
    </div>
  );
}
