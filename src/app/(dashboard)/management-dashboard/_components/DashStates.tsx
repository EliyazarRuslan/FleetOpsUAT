'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';

/** Shimmer that traces the real band shape: hero row, hero chart, two panels. */
export function DashSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="h-[132px] animate-pulse rounded-lg bg-[var(--color-warm-border)]" aria-hidden />
      <div className="h-[360px] animate-pulse rounded-lg bg-[var(--color-warm-border)]" aria-hidden />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-[280px] animate-pulse rounded-lg bg-[var(--color-warm-border)]" aria-hidden />
        <div className="h-[280px] animate-pulse rounded-lg bg-[var(--color-warm-border)]" aria-hidden />
      </div>
    </div>
  );
}

/** Non-destructive, retryable failure — the wallboard keeps its shell. */
export function DashError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <EmptyState
      tone="error"
      title="Couldn't load this section"
      description={error instanceof Error ? error.message : 'The dashboard service returned an error.'}
      action={<Button variant="command" size="sm" onClick={onRetry}>Retry</Button>}
    />
  );
}
