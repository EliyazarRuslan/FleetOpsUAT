'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

interface JobUpdatePayload {
  status?: string;
  priority?: string;
  coordinatorName?: string;
  scheduledStartAt?: string;
}

interface JobCreatePayload {
  jobType: string;
  title: string;
  sourceVehicleNumber?: string;
  replacementVehicleNumber?: string;
  scheduledStartAt?: string;
  coordinatorName?: string;
  customerName?: string;
  priority?: string;
  driverType?: string;
}

export function useJobUpdate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ jobId, payload }: { jobId: string; payload: JobUpdatePayload }) => {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(err.error ?? 'Job update failed');
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['traffic'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
    },
  });
}

export function useJobCreate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: JobCreatePayload) => {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(err.error ?? 'Job creation failed');
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['traffic'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
    },
  });
}
