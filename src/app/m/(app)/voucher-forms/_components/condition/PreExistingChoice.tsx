'use client';

import { cn } from '@/lib/utils';
import { DAMAGE_LABEL, SEVERITY_LABEL, type MarkView } from './markModel';

type BaselineStatus = 'PRE_EXISTING' | 'RESOLVED';

const CHOICES: readonly { status: BaselineStatus; title: string; hint: (since: string) => string; path: string }[] = [
  { status: 'PRE_EXISTING', title: 'Still there', hint: (since) => `Same as at ${since}`, path: 'M4.5 12.75l6 6 9-13.5' },
  { status: 'RESOLVED', title: 'Repaired', hint: (since) => `Gone since ${since}`, path: 'M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085' },
];

/**
 * A mark carried over from an earlier record (`since`: check-out, or check-in
 * for the customer's car going back out). Type and severity were fixed when it
 * was recorded, so the only question is whether it is still on the vehicle.
 */
export default function PreExistingChoice({ mark, onChoose, since = 'check-out' }: {
  mark: MarkView;
  onChoose: (status: BaselineStatus) => void;
  since?: string;
}) {
  return (
    <div className="flex flex-col gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-dashed border-[var(--color-neutral-400)] bg-[var(--color-muted-bg)] px-4 py-3">
        <div>
          <dt className="text-mobile-label text-neutral-500">Damage</dt>
          <dd className="text-mobile-support font-semibold text-charcoal">{DAMAGE_LABEL[mark.damageType]}</dd>
        </div>
        <div>
          <dt className="text-mobile-label text-neutral-500">Severity</dt>
          <dd className="text-mobile-support font-semibold text-charcoal">{SEVERITY_LABEL[mark.severity]}</dd>
        </div>
        {mark.note && (
          <div className="col-span-2">
            <dt className="text-mobile-label text-neutral-500">Note</dt>
            <dd className="text-mobile-support text-charcoal">{mark.note}</dd>
          </div>
        )}
      </dl>
      <p className="text-mobile-support font-semibold text-charcoal">Is it still there?</p>
      <div className="grid grid-cols-2 gap-3">
        {CHOICES.map((c, i) => {
          const on = mark.status === c.status;
          return (
            <button
              key={c.status}
              type="button"
              aria-pressed={on}
              data-autofocus={i === 0 ? true : undefined}
              onClick={() => onChoose(c.status)}
              className={cn(
                'interactive flex min-h-20 flex-col items-start justify-between gap-2 rounded-lg border-2 p-3 text-left transition-colors motion-reduce:transition-none',
                on ? 'border-charcoal bg-charcoal text-white' : 'border-[var(--color-warm-border)] bg-white text-charcoal',
              )}
            >
              <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d={c.path} />
              </svg>
              <span className="flex flex-col">
                <span className="text-mobile-body font-semibold">{c.title}</span>
                <span className={cn('text-mobile-label', on ? 'text-white/80' : 'text-neutral-600')}>{c.hint(since)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
