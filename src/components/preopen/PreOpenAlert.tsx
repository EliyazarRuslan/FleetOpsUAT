'use client';

import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { isPreopenClear, preopenHeadline } from '@/lib/preopen/guard';
import { preopenCheckHref } from '@/lib/preopen/types';
import { cn } from '@/lib/utils';
import type { PreOpenHint } from './usePreOpenStatus';

interface PreOpenAlertProps {
  state: PreOpenHint | null;
  className?: string;
}

const NEXT_STEP = {
  block: 'It cannot be handed over until a QC Lead signs it off. A manager can override with a reason.',
  warn: 'It can still be handed over — the handover is recorded without QC sign-off.',
} as const;

/**
 * Inline handover hint beside a plate field: red when the pre-open guard
 * blocks, amber when it only warns, nothing when the vehicle is QC-passed.
 */
export default function PreOpenAlert({ state, className }: PreOpenAlertProps) {
  if (!state || isPreopenClear(state.kind)) return null;
  const block = state.mode === 'block';
  return (
    <ErrorInlineAlert
      tone={block ? 'danger' : 'warning'}
      className={cn('flex w-full items-start', className)}
      message={(
        <span className="block">
          <span className="font-semibold">{preopenHeadline(state)}.</span>{' '}
          <span>{NEXT_STEP[block ? 'block' : 'warn']}</span>
        </span>
      )}
      action={state.checkId ? (
        <a
          href={preopenCheckHref(state.checkId)}
          target="_blank"
          rel="noopener noreferrer"
          className="dashboard-touch touch-link interactive whitespace-nowrap rounded font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        >
          Open check
        </a>
      ) : undefined}
    />
  );
}
