'use client';

import { SCOPES, type Scope } from '../_lib/period';

export function ScopeTabs({ scope, onScope }: { scope: Scope; onScope: (s: Scope) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Statement period"
      className="grid grid-cols-3 rounded-lg border border-[var(--color-warm-border)] bg-white p-1"
    >
      {SCOPES.map((s) => (
        <button
          key={s.key}
          type="button"
          role="tab"
          aria-selected={scope === s.key}
          onClick={() => onScope(s.key)}
          className={`interactive min-h-[36px] rounded-md text-xs font-semibold ${
            scope === s.key ? 'bg-[var(--color-charcoal)] text-white' : 'text-neutral-500'
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

const ARROW_PATHS = { prev: 'M15.75 19.5L8.25 12l7.5-7.5', next: 'M8.25 4.5l7.5 7.5-7.5 7.5' } as const;

function StepButton({ dir, disabled, onClick }: { dir: 'prev' | 'next'; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Previous period' : 'Next period'}
      className="interactive flex size-11 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-600 disabled:opacity-40"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={ARROW_PATHS[dir]} />
      </svg>
    </button>
  );
}

interface PeriodNavProps {
  label: string;
  atLatest: boolean;
  /** False once the viewer has stepped away from the period holding today. */
  showsToday: boolean;
  onShift: (delta: number) => void;
  onToday: () => void;
}

export function PeriodNav({ label, atLatest, showsToday, onShift, onToday }: PeriodNavProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <StepButton dir="prev" onClick={() => onShift(-1)} />
      <div className="flex min-w-0 flex-col items-center">
        <span className="truncate text-sm font-semibold text-[var(--color-charcoal)]" aria-live="polite">
          {label}
        </span>
        {!showsToday && (
          <button
            type="button"
            onClick={onToday}
            className="interactive mt-0.5 rounded-full px-2 text-3xs font-bold uppercase tracking-label text-[var(--color-gb-gold-deep)]"
          >
            Back to today
          </button>
        )}
      </div>
      <StepButton dir="next" disabled={atLatest} onClick={() => onShift(1)} />
    </div>
  );
}
