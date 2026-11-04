'use client';

import { useQuery } from '@tanstack/react-query';
import { loadTableViews, tableViewsQueryKey } from '@/lib/tableViews/store';
import type { ParsedDoc } from '@/lib/tableViews/schema';

interface AuthMe {
  success?: boolean;
  data?: { id?: number };
  user?: { id?: number };
}

/**
 * The signed-in user's id, confirmed by a fetch made after this hook
 * mounted. The QueryClient is not cleared on logout, so a cached
 * ['auth-me'] may belong to the previous user; until a fresh answer lands
 * the id is unknown and nothing user-scoped is read.
 */
export function useConfirmedUserId(enabled: boolean): { userId: number | null; isError: boolean } {
  const { data, isFetchedAfterMount, isError } = useQuery<AuthMe>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    // Always stale for this observer: it fetches on mount AND when it is
    // enabled later (a warm cache from another component would otherwise
    // suppress the fetch and leave the id unconfirmed forever).
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    enabled,
  });
  if (!enabled || !isFetchedAfterMount || isError) return { userId: null, isError: enabled && isError };
  const id = data?.data?.id ?? data?.user?.id;
  const valid = typeof id === 'number' && Number.isInteger(id);
  return { userId: valid ? id : null, isError: !valid };
}

export interface TableViewsDocState {
  userId: number | null;
  parsed: ParsedDoc | undefined;
  isLoading: boolean;
  isError: boolean;
}

/** All of this user's saved views for one table; keyed by user id and table id. */
export function useTableViewsDoc(tableId: string, enabled: boolean): TableViewsDocState {
  const { userId, isError: authError } = useConfirmedUserId(enabled);
  const query = useQuery<ParsedDoc>({
    queryKey: tableViewsQueryKey(userId ?? -1, tableId),
    queryFn: () => loadTableViews(tableId),
    enabled: enabled && userId !== null,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  return {
    userId,
    parsed: userId === null ? undefined : query.data,
    isLoading: enabled && !authError && (userId === null || query.isPending),
    isError: authError || query.isError,
  };
}
