import { cn } from '@/lib/utils';
import { progressSummary, type Workflow } from '@/lib/mobile/workflows';

interface VisitProgressProps {
  /** A workflow from `@/lib/mobile/workflows` — never a made-up sequence. */
  workflow: Workflow;
  /** Compact: bar + one text line; step names stay available to screen readers. */
  compact?: boolean;
  /** Full mode only: false drops the "Step 2 of 4" line (the step labels say it). */
  summary?: boolean;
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

/** Step label under its bar: done reads success, current is bold charcoal, next is muted. */
const LABEL_CLASS: Record<StepState, string> = {
  done: 'font-medium text-[var(--status-success-fg)]',
  current: 'font-semibold text-charcoal',
  todo: 'font-medium text-neutral-500',
};

const SR_SUFFIX: Record<StepState, string> = {
  done: ' (done)',
  current: ' (current step)',
  todo: '',
};

/**
 * Visit progress driven by a workflow definition: a text summary line and
 * 4px bars with a label under each (done / current / next); compact keeps
 * the bars and the line. Accessible: an ordered list with
 * `aria-current="step"` and a text state per step — colour is never the
 * only signal.
 */
export default function VisitProgress({ workflow, compact = false, summary = true, className }: VisitProgressProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {(compact || summary) && (
        <p className="text-mobile-label font-semibold text-neutral-600" aria-hidden>
          {progressSummary(workflow)}
        </p>
      )}
      <ol aria-label={workflow.name} className="m-0 flex list-none gap-1 p-0">
        {workflow.steps.map((step, idx) => {
          const state = stepState(idx, workflow);
          return (
            <li
              key={step.id}
              aria-current={state === 'current' ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-1.5"
            >
              <span aria-hidden className={cn('h-1 rounded-xs', BAR_CLASS[state])} />
              <span className={cn(compact ? 'sr-only' : 'text-pretty break-words text-mobile-label', !compact && LABEL_CLASS[state])}>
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
