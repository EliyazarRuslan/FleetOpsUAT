'use client';

import { Skeleton } from '@/components/ui/Skeleton';

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

/** Reusable error banner used across settings sections. */
export function ErrorBanner({ message, onRetry }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-fg)]"
    >
      <svg className="size-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
      </svg>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-[var(--status-danger-fg)]">Something went wrong</p>
        <p className="mt-0.5 break-words">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="dashboard-touch shrink-0 rounded-md border border-[var(--status-danger-border)] bg-surface-raised px-2.5 py-1 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
        >
          Retry
        </button>
      )}
    </div>
  );
}

/** Compact skeleton row for table-shaped settings lists. */
export function TableRowSkeleton({ cols = 5 }: { cols?: number }) {
  return (
    <div aria-hidden role="presentation" className="flex items-center gap-4 px-4 py-3 border-b border-neutral-100 last:border-0">
      {Array.from({ length: cols }).map((_, i) => (
        <Skeleton
          key={i}
          className={`h-4 ${i === 0 ? 'w-32' : i === 1 ? 'flex-1 min-w-0' : 'w-20'}`}
        />
      ))}
    </div>
  );
}

/** Mobile skeleton card for the stacked-card layout used on small screens. */
export function MobileCardSkeleton() {
  return (
    <div aria-hidden role="presentation" className="px-4 py-3 border-b border-neutral-100 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-5 w-14 rounded-sm" />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Skeleton className="h-4 w-20 rounded-sm" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}
