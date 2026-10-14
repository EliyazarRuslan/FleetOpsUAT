'use client';

import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import { SCOPES, type Scope } from '../_lib/period';

const SCOPE_OPTIONS = SCOPES.map((s) => ({ value: s.key, label: s.label }));

export function ScopeTabs({ scope, onScope }: { scope: Scope; onScope: (s: Scope) => void }) {
  return <SegmentedTabs options={SCOPE_OPTIONS} value={scope} onChange={onScope} label="Statement period" />;
}

const ARROW_PATHS = { prev: 'M15.75 19.5L8.25 12l7.5-7.5', next: 'M8.25 4.5l7.5 7.5-7.5 7.5' } as const;

function StepButton({ dir, disabled, onClick }: { dir: 'prev' | 'next'; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Previous period' : 'Next period'}
      className="interactive flex size-12 shrink-0 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-700 disabled:cursor-not-allowed disabled:opacity-50"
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

/** Strong period label between previous / next, with a way back to today. */
export function PeriodNav({ label, atLatest, showsToday, onShift, onToday }: PeriodNavProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <StepButton dir="prev" onClick={() => onShift(-1)} />
      <div className="flex min-w-0 flex-col items-center text-center">
        <span className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Period</span>
        <span className="text-xl font-semibold text-charcoal" aria-live="polite">
          {label}
        </span>
        {!showsToday && (
          <button
            type="button"
            onClick={onToday}
            className="interactive min-h-11 rounded-sm px-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
          >
            Back to today
          </button>
        )}
      </div>
      <StepButton dir="next" disabled={atLatest} onClick={() => onShift(1)} />
    </div>
  );
}
