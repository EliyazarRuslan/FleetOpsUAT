'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';

export type LoadStatus = 'loading' | 'success' | 'error' | 'notFound' | 'timeout';

interface InspectionLoadStateProps {
  status: LoadStatus;
  error: string;
  onRetry: () => void;
  /** Record exists but has no fields filled in — "not found" layout with different copy. */
  emptyRecord?: boolean;
}

function RetryActions({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap gap-2 justify-center">
      <Link href="/inspections">
        <Button variant="ghost" size="sm">Back to Inspections</Button>
      </Link>
      <Button size="sm" onClick={() => onRetry()}>Retry</Button>
    </div>
  );
}

/**
 * Loading / Error / 404 / Timeout states. Renders terminal-ish states as
 * centered cards with icon + description + action so the user always has a
 * clear next step — never a bare spinner. Any non-loading status without data
 * (including `success` with a null payload) falls through to "not found".
 */
export default function InspectionLoadState({ status, error, onRetry, emptyRecord = false }: InspectionLoadStateProps) {
  if (status === 'loading') {
    return (
      <output
        className="card mx-auto flex max-w-md flex-col items-center justify-center gap-3 px-6 py-10 text-center"
        aria-label="Loading inspection"
      >
        <div className="flex size-12 items-center justify-center rounded-full bg-neutral-100">
          <Spinner size="md" />
        </div>
        <div>
          <p className="text-base font-semibold text-charcoal">Loading inspection…</p>
          <p className="mt-1 text-sm text-neutral-500">Fetching photos, checks, and signatures.</p>
        </div>
      </output>
    );
  }

  if (status === 'timeout') {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          tone="error"
          title="This is taking longer than expected"
          description="The server didn't respond in time. Check your connection and try again."
          action={<RetryActions onRetry={onRetry} />}
        />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          tone="error"
          title="Failed to load inspection"
          description={error || 'Something went wrong while loading this inspection.'}
          action={<RetryActions onRetry={onRetry} />}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <EmptyState
        title={emptyRecord ? 'No inspection data yet' : 'Inspection not found'}
        description={emptyRecord ? 'This inspection record has no fields filled in.' : 'This inspection may have been deleted or the link is invalid.'}
        action={
          <Link href="/inspections">
            <Button size="sm">Back to Inspections</Button>
          </Link>
        }
      />
    </div>
  );
}
