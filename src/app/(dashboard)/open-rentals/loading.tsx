export default function Loading() {
  return (
    <div className="space-y-5 page-container-fluid">
      <div className="space-y-2" aria-hidden>
        <div className="h-3 w-24 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-6 w-64 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-3 w-80 animate-pulse rounded bg-[var(--color-warm-border)]" />
      </div>
      <div className="grid grid-cols-3 gap-3" aria-hidden>
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-24" />
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-24" />
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-24" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2" aria-hidden>
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-40" />
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-40" />
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-40" />
        <div className="animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] h-40" />
      </div>
      <span className="sr-only">Loading open rentals</span>
    </div>
  );
}
