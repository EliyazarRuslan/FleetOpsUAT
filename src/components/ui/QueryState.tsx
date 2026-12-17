'use client';

import type { ReactNode } from 'react';
import Button from './Button';
import ErrorInlineAlert from './ErrorInlineAlert';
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
  errorTitle?: string;
  /** True when the loaded data has no rows. */
  isEmpty?: boolean;
  /** Keep usable cached results visible if a background refresh fails. */
  hasData?: boolean;
  empty?: QueryEmpty;
  /** Custom loading placeholder; defaults to `SkeletonList`. */
  skeleton?: ReactNode;
  /** Render states without a card surface (inside an existing card). */
  bare?: boolean;
  children: ReactNode;
}

type QueryFailureProps = Pick<QueryStateProps, 'query' | 'what' | 'hasData' | 'bare' | 'errorTitle'>;

/** A failed initial load owns the region. A failed refresh leaves cached results usable. */
export function QueryFailure({ query, what, hasData, bare, errorTitle }: QueryFailureProps) {
  if (!hasData) {
    return <ErrorState role="alert" compact bare={bare} what={what} title={errorTitle} error={query.error} onRetry={query.refetch} />;
  }
  return (
    <ErrorInlineAlert
      tone="warning"
      message={`Couldn't refresh ${what}. Showing the last available data.`}
      action={<Button variant="ghost" size="sm" onClick={() => void query.refetch()}>Retry</Button>}
    />
  );
}

/**
 * The one loading / error / empty switch for a TanStack Query result:
 * pending → skeleton (never a false "0 rows"), error → `ErrorState` with a
 * working Retry, empty → `EmptyState` saying why plus a next step, otherwise
 * the children. With `placeholderData: keepPreviousData` the old rows stay
 * visible while a new page loads.
 */
export default function QueryState({
  query, what, errorTitle, isEmpty = false, hasData = false, empty, skeleton, bare = false, children,
}: QueryStateProps) {
  const failure = query.isError && (
    <QueryFailure query={query} what={what} hasData={hasData} bare={bare} errorTitle={errorTitle} />
  );
  if (failure && !hasData) return failure;
  if (query.isPending) return <>{skeleton ?? <SkeletonList label={what} />}</>;
  return (
    <>
      {failure}
      {isEmpty ? (
        <EmptyState
          compact
          bare={bare}
          title={empty?.title ?? `No ${what} yet`}
          description={empty?.description}
          action={empty?.action}
        />
      ) : children}
    </>
  );
}
