'use client';

import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import LoadingSkeleton from './LoadingSkeleton';

interface PoolListGateProps {
  isError: boolean;
  isLoading: boolean;
  isEmpty: boolean;
  onRetry: () => void;
  children: ReactNode;
}

/** Error → loading → empty gate in front of the pool list; renders children once there is data. */
export default function PoolListGate({ isError, isLoading, isEmpty, onRetry, children }: PoolListGateProps) {
  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load replacement pool"
        description="The replacements service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={() => onRetry()}>Retry</Button>}
      />
    );
  }
  if (isLoading) {
    return (
      <div className="card overflow-hidden">
        <LoadingSkeleton />
      </div>
    );
  }
  if (isEmpty) {
    return (
      <EmptyState
        title="No vehicles match your filters"
        description="Try clearing the search or selecting a different status."
      />
    );
  }
  return <>{children}</>;
}
