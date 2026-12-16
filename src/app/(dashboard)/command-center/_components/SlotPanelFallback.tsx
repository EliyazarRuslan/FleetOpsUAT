'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import EmptyState from '@/components/ui/EmptyState';
import type { SlotPanelState } from '../_lib/slotPanelState';

interface SlotPanelFallbackProps {
  state: Exclude<SlotPanelState, 'table' | 'empty'>;
  isFetching: boolean;
  refetch: () => void;
}

/** First-load skeleton or failed-load body of a slot panel. Empty lanes
 *  render as a single line instead (EmptySlotLine). */
export default function SlotPanelFallback({ state, isFetching, refetch }: SlotPanelFallbackProps) {
  if (state === 'loading') {
    return (
      <div className="space-y-2 px-4 py-3">
        <div className="skeleton h-4 w-3/4" />
        <div className="skeleton h-4 w-1/2" />
      </div>
    );
  }
  return (
    <EmptyState
      compact
      bare
      tone="error"
      title="Failed to load"
      action={
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className={cn('dashboard-touch text-sm font-medium text-ink underline underline-offset-2 hover:text-neutral-700', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
        >
          {isFetching ? 'Retrying…' : 'Retry'}
        </button>
      }
    />
  );
}
