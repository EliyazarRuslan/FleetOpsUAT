'use client';

import { cn } from '@/lib/utils';
import { STEPS, type Issue, type StepId } from '@/lib/accidents/mobile/steps';

interface StepNavProps {
  current: StepId;
  byStep: Record<StepId, Issue[]>;
  onGo: (step: StepId) => void;
  /** Hide the "to fix" counts (signed / void statements). */
  locked: boolean;
}

/** All seven steps, each with what it still needs; the current one is marked for assistive tech. */
export default function StepNav({ current, byStep, onGo, locked }: StepNavProps) {
  return (
    <nav aria-label="Statement steps" className="card p-2">
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {STEPS.map((s, i) => {
          const open = byStep[s.id].length;
          const active = s.id === current;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onGo(s.id)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'interactive flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal',
                  active ? 'bg-charcoal font-semibold text-white' : 'text-charcoal hover:bg-[var(--color-cream)]',
                )}
              >
                <span>{i + 1}. {s.label}</span>
                {!locked && open > 0 && (
                  <span className={cn('text-xs font-semibold', active ? 'text-[var(--color-primary)]' : 'text-[var(--color-warning)]')}>
                    {open} to fix
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
