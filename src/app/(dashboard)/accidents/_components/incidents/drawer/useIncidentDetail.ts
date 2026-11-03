'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { incidentApi, incidentKeys } from '../../../_lib/incidentApi';

/** The open case's drawer data; `refresh` also refreshes the legacy registers (status writes move `section`). */
export function useIncidentDetail(caseId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: incidentKeys.detail(caseId), queryFn: () => incidentApi.detail(caseId) });
  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: incidentKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['accidents'] }),
    ]);
  }, [queryClient]);
  return { query, refresh };
}
