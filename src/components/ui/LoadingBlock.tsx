'use client';

import React, { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import Spinner from './spinner';
import Button from './Button';

interface LoadingBlockProps {
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** How long to wait before showing the "Still loading…" retry nudge. Default 12000ms. */
  timeoutMs?: number;
  /** Container class (centering / padding / min-height). */
  className?: string;
  /** Rendered when not loading and not errored. */
  children?: React.ReactNode;
  /** Override label for the slow-load nudge. */
  slowLabel?: string;
}

/**
 * Centered spinner with a timeout-aware retry nudge. Use as a bounded
 * loading surface inside a card/panel — not as a full-screen overlay.
 *
 *  - `loading` → spinner, then after `timeoutMs` a "Still loading…" retry hint.
 *  - `error`   → error message + optional retry button.
 *  - else      → `children`.
 */
export default function LoadingBlock({
  loading = false,
  error = null,
  onRetry,
  timeoutMs = 12000,
  className,
  children,
  slowLabel = 'Still loading…',
}: LoadingBlockProps) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), Math.max(0, timeoutMs));
    return () => window.clearTimeout(t);
  }, [loading, timeoutMs]);

  if (error) {
    return (
      <div
        role="alert"
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-xl border border-red-100 bg-red-50/60 px-6 py-10 text-center',
          className,
        )}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3m0 3h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-charcoal">Something went wrong</p>
          <p className="mt-0.5 text-xs text-neutral-500">{error}</p>
        </div>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Loading"
        className={cn(
          'flex flex-col items-center justify-center gap-3 px-6 py-10 text-center',
          className,
        )}
      >
        <Spinner size="md" />
        {slow && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-neutral-500">{slowLabel}</p>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  return <>{children}</>;
}
