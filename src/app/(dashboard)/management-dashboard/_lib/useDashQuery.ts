'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { DashTab } from '@/lib/managementDashboard/types';
import { toQuery, type DashState } from './dashUrl';

/** Human-readable failure for a non-2xx band response. */
function describe(status: number): string {
  if (status === 401) return 'Your session expired — sign in again.';
  if (status === 403) return 'You do not have access to this section.';
  if (status === 400) return 'That date range is not valid.';
  return `The dashboard service returned ${status}.`;
}

/**
 * One band's payload. Every tab polls on the same 60 s cadence as the spec's
 * "Live" indicator; `useSocketEvents` additionally invalidates the
 * `['management-dashboard']` prefix on job/timesheet traffic.
 */
export function useDashQuery<T>(tab: DashTab, state: DashState, enabled = true): UseQueryResult<T> {
  const query = toQuery(state);
  return useQuery<T>({
    queryKey: ['management-dashboard', tab, query],
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await fetch(`/api/management-dashboard/${tab}${query}`);
      if (!res.ok) throw new Error(describe(res.status));
      const body = await res.json();
      if (!body?.success || !body.data) throw new Error(body?.error ?? 'The dashboard service returned no data.');
      return body.data as T;
    },
  });
}
