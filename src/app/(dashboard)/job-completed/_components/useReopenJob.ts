'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { CompletedJob } from './completedJobList.types';

async function patchReadyReturn(id: string): Promise<void> {
  const res = await fetch('/api/detailing', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, status: 'READY_RETURN' }),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error || 'Reopen failed');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Reopen failed');
}

/**
 * Direct CCE reopen — the job goes back to READY_RETURN, so it lands in the
 * planner's Ready To Return Vehicles section (that bucket keys off status +
 * ready_return_at, which PATCH re-stamps on the transition, restarting the
 * Day N clock and the 60-day window). job_date/time_slot are left alone. The
 * audit trail comes from the same logPatchAudit the planner write uses.
 */
export function useReopenJob(onDone: () => void) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<CompletedJob | null>(null);
  const mutation = useMutation({
    mutationFn: (job: CompletedJob) => patchReadyReturn(job.id),
    onSuccess: (_data, job) => {
      toast.success(`${job.vehicleNumber || 'Job'} reopened — back in Ready To Return`);
      setTarget(null);
      onDone();
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
      void queryClient.invalidateQueries({ queryKey: ['job-completed'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Reopen failed'),
  });
  return {
    target,
    setTarget,
    pending: mutation.isPending,
    confirm: () => {
      if (target) mutation.mutate(target);
    },
  };
}
