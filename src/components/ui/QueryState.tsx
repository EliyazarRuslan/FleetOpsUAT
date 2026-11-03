'use client';

import type { ReactNode } from 'react';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import SkeletonList from './SkeletonList';

/** The slice of a TanStack Query result that QueryState reads. */
export interface QueryLike {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

export interface QueryEmpty {
  /** Say why it's empty: "No vehicles are due this month". */
  title: string;
  description?: ReactNode;
  /** The next step, e.g. a "Clear filters" or "Add a vehicle" button. */
  action?: ReactNode;
}

export interface QueryStateProps {
  query: QueryLike;
  /** Plural noun for loading / error copy: "vehicles". */
  what: string;
  /** True when the loaded data has no rows. */
  isEmpty?: boolean;
  empty?: QueryEmpty;
  /** Custom loading placeholder; defaults to `SkeletonList`. */
  skeleton?: ReactNode;
  /** Render states without a card surface (inside an existing card). */
  bare?: boolean;
  children: ReactNode;
}

/**
 * The one loading / error / empty switch for a TanStack Query result:
 * pending → skeleton (never a false "0 rows"), error → `ErrorState` with a
 * working Retry, empty → `EmptyState` saying why plus a next step, otherwise
 * the children. With `placeholderData: keepPreviousData` the old rows stay
 * visible while a new page loads.
 */
export default function QueryState({ query, what, isEmpty = false, empty, skeleton, bare = false, children }: QueryStateProps) {
  if (query.isError) {
    return <ErrorState compact bare={bare} what={what} error={query.error} onRetry={query.refetch} />;
  }
  if (query.isPending) return <>{skeleton ?? <SkeletonList label={what} />}</>;
  if (isEmpty) {
    return (
      <EmptyState
        compact
        bare={bare}
        title={empty?.title ?? `No ${what} yet`}
        description={empty?.description}
        action={empty?.action}
      />
    );
  }
  return <>{children}</>;
}
