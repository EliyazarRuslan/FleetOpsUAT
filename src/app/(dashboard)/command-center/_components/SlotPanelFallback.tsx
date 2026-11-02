'use client';

import type { SlotPanelState } from '../_lib/slotPanelState';

interface SlotPanelFallbackProps {
  state: Exclude<SlotPanelState, 'table'>;
  isFetching: boolean;
  refetch: () => void;
  onAdd: () => void;
}

/** The three non-table bodies of a slot panel — skeleton, failed-load, empty lane. */
export default function SlotPanelFallback({ state, isFetching, refetch, onAdd }: SlotPanelFallbackProps) {
  if (state === 'loading') {
    return (
      <div className="border border-t-0 border-warm-border rounded-b-lg bg-surface-raised px-4 py-3 space-y-2">
        <div className="skeleton h-4 w-3/4" />
        <div className="skeleton h-4 w-1/2" />
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="border border-t-0 border-warm-border rounded-b-lg bg-surface-raised p-4 text-center text-sm text-neutral-500">
        <span className="text-[var(--status-danger-fg)]">Failed to load</span>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="ml-2 font-semibold text-ink underline underline-offset-2 hover:text-neutral-700 disabled:opacity-60"
        >
          {isFetching ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    );
  }
  return (
    <div className="border border-t-0 border-warm-border rounded-b-lg bg-surface-raised px-4 py-6 text-center text-sm text-neutral-500">
      No jobs in this slot. Click + to add
      <button type="button" onClick={onAdd} className="ml-2 not-italic text-ink font-semibold hover:underline">+ Add</button>
    </div>
  );
}
