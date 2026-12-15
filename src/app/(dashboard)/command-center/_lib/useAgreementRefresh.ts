'use client';

import { useEffect, useRef } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AgreementFields, AgreementLookup } from '@/lib/agreementStatus';
import { isOpenStatus } from '@/lib/managementDashboard/identity';
import { isBoardResponse } from './laneReorderCache';
import type { DetailingJob, JobDetailResponse } from './types';

type Refresh = AgreementFields & { maximo: AgreementLookup | { kind: 'skipped' } };

function merge(client: QueryClient, original: DetailingJob, data: Refresh) {
  const { agreementNo, agreementStatus, agreementSource, agreementCheckedAt } = data;
  function update<T extends DetailingJob>(job: T): T {
    if (job.id !== original.id || job.vehicleNumber !== original.vehicleNumber ||
        job.agreementNo !== original.agreementNo || job.agreementCheckedAt !== original.agreementCheckedAt) return job;
    return { ...job, agreementNo, agreementStatus, agreementSource, agreementCheckedAt };
  }
  client.setQueryData<JobDetailResponse>(['detailing-job', original.id], old => old?.data?.job
    ? { ...old, data: { ...old.data, job: update(old.data.job) } } : old);
  client.setQueriesData({ queryKey: ['detailing'] }, old => {
    if (!isBoardResponse(old)) return old;
    const slots = Object.fromEntries(Object.entries(old.data.slots).map(([slot, jobs]) => [slot, jobs.map(update)]));
    return { ...old, data: { ...old.data, slots, returned: old.data.returned?.map(update) } };
  });
}

async function refresh(client: QueryClient, job: DetailingJob, fresh: boolean): Promise<Refresh | null> {
  try {
    const response = await fetch('/api/detailing/agreement-refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: job.id, ...(fresh ? { fresh } : {}) }),
    });
    if (!response.ok) return null;
    const { data } = await response.json() as { data: Refresh };
    if (data.maximo.kind !== 'unavailable') merge(client, job, data);
    return data;
  } catch { return null; }
}

export function useAgreementRefresh(job: DetailingJob) {
  const client = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (original: DetailingJob) => refresh(client, original, false),
    retry: false,
    networkMode: 'always',
  });
  const opened = useRef<string | null>(null);
  useEffect(() => {
    // A finished job keeps the agreement it had; the server will not refresh it either.
    if (job.agreementLookupConfigured === false || !isOpenStatus(job.status) || opened.current === job.id) return;
    opened.current = job.id;
    if (!job.agreementCheckedAt || Date.now() - Date.parse(job.agreementCheckedAt) > 600000) {
      mutate(job);
    }
  }, [mutate, job]);
  return () => refresh(client, job, true);
}
