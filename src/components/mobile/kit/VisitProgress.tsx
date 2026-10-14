import { cn } from '@/lib/utils';
import { progressSummary, type Workflow } from '@/lib/mobile/workflows';

interface VisitProgressProps {
  /** A workflow from `@/lib/mobile/workflows` — never a made-up sequence. */
  workflow: Workflow;
  /** Compact: bar + one text line; step names stay available to screen readers. */
  compact?: boolean;
  className?: string;
}

type StepState = 'done' | 'current' | 'todo';

function stepState(idx: number, wf: Workflow): StepState {
  if (wf.complete || idx < wf.currentIndex) return 'done';
  return idx === wf.currentIndex ? 'current' : 'todo';
}

const BAR_CLASS: Record<StepState, string> = {
  done: 'bg-[var(--color-success)]',
  current: 'bg-[var(--color-primary)]',
  todo: 'bg-[var(--color-warm-border)]',
};

const SR_SUFFIX: Record<StepState, string> = {
  done: ' (done)',
  current: ' (current step)',
  todo: '',
};

/**
 * Compact visit progress driven by a workflow definition. Accessible: an
 * ordered list with `aria-current="step"`, a visible text summary, and a
 * text state per step — colour is never the only signal.
 */
export default function VisitProgress({ workflow, compact = false, className }: VisitProgressProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <p className="text-mobile-label font-semibold text-neutral-600" aria-hidden>
        {progressSummary(workflow)}
      </p>
      <ol aria-label={workflow.name} className="m-0 flex list-none gap-1 p-0">
        {workflow.steps.map((step, idx) => {
          const state = stepState(idx, workflow);
          return (
            <li
              key={step.id}
              aria-current={state === 'current' ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              <span aria-hidden className={cn('h-1.5 rounded-full', BAR_CLASS[state])} />
              <span
                className={cn(
                  compact
                    ? 'sr-only'
                    : 'text-pretty break-words text-mobile-label',
                  !compact && (state === 'current' ? 'font-semibold text-charcoal' : 'text-neutral-500'),
                )}
              >
                {step.label}
                <span className="sr-only">{SR_SUFFIX[state]}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
