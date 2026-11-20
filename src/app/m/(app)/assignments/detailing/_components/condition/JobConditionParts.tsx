'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import type { JobStage } from '@/lib/jobMarking/jobVoucher';
import type { RentalFamilyId } from '@/lib/vehicleVouchers/families';
import type { StageState, StageSummary } from './jobConditionSummary';

const STATE_TONE: Record<StageState, StatusTone> = {
  none: 'neutral',
  recorded: 'info',
  signed: 'success',
};

interface StageChipsProps {
  stages: readonly JobStage[];
  selectedKey: string | null;
  summaryOf: (sectionKey: string) => StageSummary;
  onSelect: (sectionKey: string) => void;
}

/** One chip per stage, single-select. The selected one carries a check mark and a heavier border, not colour alone. */
export function StageChips({ stages, selectedKey, summaryOf, onSelect }: StageChipsProps) {
  return (
    <div role="group" aria-label="Stage" className="grid grid-cols-2 gap-2">
      {stages.map((stage) => {
        const selected = stage.sectionKey === selectedKey;
        const summary = summaryOf(stage.sectionKey);
        return (
          <button
            key={stage.sectionKey}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(stage.sectionKey)}
            className={cn(
              'interactive flex min-h-16 flex-col items-start justify-center gap-1 rounded-md border bg-white px-3 py-2 text-left',
              selected
                ? 'border-2 border-[var(--color-charcoal)] bg-[var(--color-muted-bg)]'
                : 'border-[var(--color-warm-border)] hover:border-[var(--color-primary)]',
            )}
          >
            <span className="flex w-full items-start gap-1.5 text-mobile-support font-semibold text-[var(--color-charcoal)]">
              <span className="min-w-0 flex-1 break-words">{stage.label}</span>
              {selected && (
                <svg aria-hidden className="mt-0.5 size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              )}
            </span>
            <StatusBadge tone={STATE_TONE[summary.state]} size="sm">{summary.line}</StatusBadge>
          </button>
        );
      })}
    </div>
  );
}

const TERMS: readonly { family: RentalFamilyId; label: string }[] = [
  { family: 'rental-st', label: 'Short-term' },
  { family: 'rental-lt', label: 'Long-term' },
];

/** Asked once, before a rental job's first voucher: which rental form it takes. */
export function RentalTermQuestion({ busy, onPick }: { busy: boolean; onPick: (family: RentalFamilyId) => void }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="card p-4">
      <h5 id={headingId} className="m-0 text-mobile-body font-semibold text-[var(--color-charcoal)]">
        Short-term or long-term rental?
      </h5>
      <p className="m-0 mt-1 text-mobile-support text-neutral-600">This picks the rental form the marks go on.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {TERMS.map((term) => (
          <button
            key={term.family}
            type="button"
            onClick={() => onPick(term.family)}
            disabled={busy}
            className="interactive min-h-14 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-mobile-body font-semibold text-[var(--color-charcoal)] hover:border-[var(--color-primary)] disabled:opacity-50"
          >
            {term.label}
          </button>
        ))}
      </div>
    </section>
  );
}
