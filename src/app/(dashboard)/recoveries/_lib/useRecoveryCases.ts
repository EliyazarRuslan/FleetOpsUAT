'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClosedCasesMeta } from './closedCases';
import type { BreakdownCase } from './types';

export interface RecoveryCasesResponse {
  success: boolean;
  data: BreakdownCase[];
  /** Closed-history cap readout (present with includeResolved=true). */
  meta?: ClosedCasesMeta;
}

/** Open cases plus the closed history, refreshed every 15s. */
export function useRecoveryCases() {
  return useQuery<RecoveryCasesResponse>({
    queryKey: ['breakdowns'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?includeResolved=true');
      if (!res.ok) throw new Error(`Failed to load breakdowns (HTTP ${res.status})`);
      const result = await res.json();
      if (!result.success || !Array.isArray(result.data)) throw new Error('Invalid recovery response');
      return result;
    },
    refetchInterval: 15_000,
  });
}

/** Resolve a case with the reason captured in the Resolve case dialog. */
export function useResolveCase(onResolved: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await fetch(`/api/breakdowns/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'RESOLVED', reason }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onSuccess: () => {
      onResolved();
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    },
  });
}
