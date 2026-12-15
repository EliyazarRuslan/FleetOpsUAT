'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useStagedEdits, type StagedEditsApi } from '@/hooks/useStagedEdits';
import { withStagedField } from './stagedJobField';
import type { JobDetailResponse } from './types';

/**
 * Autosaving edit buffer for surfaces that expand ONE detailing job fetched by
 * id (the planner's breakdown table, the recoveries case table). Optimistic
 * writes land on the ['detailing-job', id] cache the panel reads.
 *
 * `listKeys` names the list queries whose rows also move when the job changes
 * — a status change, a reschedule or a CCR assignment shows up there too. Pass
 * a module-scope array so the buffer isn't rebuilt on every render.
 */
export function useJobDetailEdits(listKeys: QueryKey[]): StagedEditsApi {
  const queryClient = useQueryClient();

  return useStagedEdits({
    queryKey: ['detailing-job'],
    silentSuccess: true,
    patchRow: async (id, fields) => {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
      for (const key of listKeys) queryClient.invalidateQueries({ queryKey: key });
    },
    applyOptimistic: (old, id, field, value) => {
      const res = old as JobDetailResponse | undefined;
      if (!res?.data || res.data.job.id !== id) return old;
      return {
        ...res,
        data: {
          ...res.data,
          job: withStagedField(res.data.job, field, value),
          // Reschedule edits move the job itself — keep the panel's date/slot
          // in step so its draft controls don't read the old position.
          ...(field === 'jobDate' ? { jobDate: value } : {}),
          ...(field === 'timeSlot' ? { timeSlot: value } : {}),
        },
      };
    },
  });
}
