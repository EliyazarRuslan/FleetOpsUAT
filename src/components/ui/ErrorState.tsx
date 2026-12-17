'use client';

import { useState } from 'react';
import Button from './Button';
import EmptyState from './EmptyState';
import { plainErrorMessage } from './errorMessage';

export interface ErrorStateProps {
  role?: 'status' | 'alert';
  /** What failed to load, in the plural: "vehicles" → "Couldn't load vehicles". */
  what: string;
  /** Override the default heading when the section already has established copy. */
  title?: string;
  /** The thrown error; shown as a plain-language sentence. */
  error?: unknown;
  /** Re-runs the request (TanStack Query `refetch`). Omit only when retrying can't help. */
  onRetry?: () => unknown;
  /** One-line layout for a section or table body. */
  compact?: boolean;
  /** Drop the card surface when already inside one. */
  bare?: boolean;
  className?: string;
}

/**
 * The one "couldn't load" state: plain-language reason plus a Retry that
 * really refetches (the button shows "Retrying…" until the request settles).
 * Use instead of an empty table when a request fails — never show "0 rows".
 */
export default function ErrorState({ role, what, title, error, onRetry, compact, bare, className }: ErrorStateProps) {
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    if (!onRetry) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <EmptyState
      role={role}
      tone="error"
      compact={compact}
      bare={bare}
      className={className}
      title={title ?? `Couldn't load ${what}`}
      description={plainErrorMessage(error)}
      action={
        onRetry && (
          <Button variant="command" size="md" onClick={() => void retry()} disabled={retrying}>
            {retrying ? 'Retrying…' : 'Retry'}
          </Button>
        )
      }
    />
  );
}
