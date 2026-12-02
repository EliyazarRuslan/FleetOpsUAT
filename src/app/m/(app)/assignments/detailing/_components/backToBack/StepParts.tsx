import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';

/** A step that cannot go on: the reason (server words, or no signal) and the way back. */
export function StepError({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <p role="alert" className={cn('rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.danger)}>{message}</p>
      {action}
    </div>
  );
}

/** Inline error under a step's buttons (shown with the server's message). */
export function InlineError({ message }: { message: string }) {
  if (!message) return null;
  return <p role="alert" className={cn('rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.danger)}>{message}</p>;
}
