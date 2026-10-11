'use client';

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
          className="text-sm font-medium text-charcoal underline underline-offset-2 hover:text-neutral-700 disabled:opacity-60"
        >
          {isFetching ? 'Retrying…' : 'Retry'}
        </button>
      }
    />
  );
}
