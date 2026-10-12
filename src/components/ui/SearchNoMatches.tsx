'use client';

import Button from './Button';
import EmptyState from './EmptyState';

/**
 * Empty result for a live search: 'No vehicles match "SNC1"' plus a Clear
 * search button. Pass the raw typed text so the user sees their own words.
 */
export default function SearchNoMatches({
  noun,
  query,
  onClear,
  hint,
  bare = true,
}: {
  /** Plural noun: "vehicles", "jobs". */
  noun: string;
  query: string;
  onClear: () => void;
  /** Optional extra next step, e.g. "Or clear the status filter." */
  hint?: string;
  bare?: boolean;
}) {
  return (
    <EmptyState
      compact
      bare={bare}
      title={`No ${noun} match “${query.trim()}”`}
      description={hint ?? 'Check the spelling, or clear the search to see everything.'}
      action={
        <Button variant="command" size="sm" onClick={onClear}>
          Clear search
        </Button>
      }
    />
  );
}
