'use client';

import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { holdCaseHref, holdHeadline, type AccidentHold } from '@/lib/accidents/bookingHold';
import { cn } from '@/lib/utils';

interface AccidentHoldAlertProps {
  hold: AccidentHold | null;
  className?: string;
}

const NEXT_STEP = {
  BLOCK: 'It cannot be booked out until the case is cleared. A manager can override with a reason.',
  WARN: 'It can still be booked out — check the damage first.',
} as const;

/**
 * Inline booking-guard hint beside a plate field: red when the vehicle is
 * blocked, amber when it only warns, nothing when there is no open case.
 */
export default function AccidentHoldAlert({ hold, className }: AccidentHoldAlertProps) {
  if (!hold || hold.level === 'NONE') return null;
  const tone = hold.level === 'BLOCK' ? 'danger' : 'warning';
  return (
    <ErrorInlineAlert
      tone={tone}
      className={cn('flex w-full items-start', className)}
      message={(
        <span className="block">
          <span className="font-semibold">{holdHeadline(hold)}</span>{' '}
          <span>{NEXT_STEP[hold.level]}</span>
        </span>
      )}
      action={hold.caseId ? (
        <a
          href={holdCaseHref(hold.caseId)}
          target="_blank"
          rel="noopener noreferrer"
          className="dashboard-touch touch-link interactive whitespace-nowrap rounded font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        >
          Open case
        </a>
      ) : undefined}
    />
  );
}
