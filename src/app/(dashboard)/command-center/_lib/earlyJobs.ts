'use client';

import { fmtMoney } from '@/lib/format/number';
import { useMemo } from 'react';
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, EARLY_JOB_TAG_LIMIT, type EarlyJobAction } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '@/server/claims/earlyJobList';

export type { EarlyJobItem };

export interface EarlyJobList {
  cutoff: string;
  tagLimit: string;
  amount: number;
  items: EarlyJobItem[];
}

type Filter = { date: string } | { jobId: string };

/** Own root key — NOT under ['detailing']: board-wide cache writers treat
 *  every ['detailing', …] entry as a board payload. Live refresh comes from
 *  useSocketEvents' job:updated handler. */
export const EARLY_JOBS_KEY = ['early-jobs'] as const;
const keyOf = (f: Filter) => [...EARLY_JOBS_KEY, 'date' in f ? `d:${f.date}` : `j:${f.jobId}`] as const;

/** The API's error text when it sent one (409 cap message etc.), else the fallback. */
async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

async function fetchList(f: Filter): Promise<EarlyJobList> {
  const qs = 'date' in f ? `date=${encodeURIComponent(f.date)}` : `jobId=${encodeURIComponent(f.jobId)}`;
  const res = await fetch(`/api/detailing/early-starts?${qs}`);
  if (!res.ok) throw await errorOf(res, 'Failed to load early jobs');
  const json = (await res.json()) as { data?: Partial<EarlyJobList> | null };
  const data = json.data ?? {};
  // Never trust the shape: a missing list renders as "no early jobs", not a crash.
  return {
    cutoff: data.cutoff ?? EARLY_JOB_CUTOFF,
    tagLimit: data.tagLimit ?? EARLY_JOB_TAG_LIMIT,
    amount: data.amount ?? EARLY_JOB_AMOUNT,
    items: Array.isArray(data.items) ? data.items : [],
  };
}

export function useEarlyJobs(filter: Filter, enabled = true) {
  return useQuery({ queryKey: keyOf(filter), queryFn: () => fetchList(filter), staleTime: 15_000, enabled });
}

export interface EarlyJobVars {
  item: EarlyJobItem;
  action: EarlyJobAction;
  note?: string;
}

async function postAction({ item, action, note }: EarlyJobVars): Promise<void> {
  const res = await fetch('/api/detailing/early-starts/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId: item.jobId, decision: action, ...(note ? { note } : {}) }),
  });
  if (!res.ok) throw await errorOf(res, 'Early Job change not saved');
}

const DONE: Record<EarlyJobAction, string> = {
  UNTAG: 'Early Job untagged',
  RESTORE: `Early Job ${fmtMoney(EARLY_JOB_AMOUNT)} restored`,
  RETAG: 'Tagged Early Job',
};

/** Every Early Job change shares this key, so any component can see which jobs are saving. */
const EARLY_JOB_ACTION_KEY = ['early-job-action'] as const;

/** Untag / restore / re-tag. Not optimistic — the server re-checks state, cap and reason. */
export function useEarlyJobAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: EARLY_JOB_ACTION_KEY,
    mutationFn: postAction,
    onSuccess: (_d, { item, action }) => toast.success(`${DONE[action]} — ${item.vehicleNumber ?? item.jobRef ?? 'job'}`),
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Early Job change not saved', 6000),
    onSettled: (_d, _e, { item }) => {
      void qc.invalidateQueries({ queryKey: EARLY_JOBS_KEY });
      void qc.invalidateQueries({ queryKey: ['job-claims', item.jobId] });
    },
  });
}

/**
 * Jobs with an Early Job change in flight, read from the mutation cache — the
 * board section, drawer toggle and claim note all lock the same job together.
 */
export function usePendingEarlyJobs(): ReadonlySet<string> {
  const ids = useMutationState({
    filters: { mutationKey: EARLY_JOB_ACTION_KEY, status: 'pending' },
    select: (m) => (m.state.variables as EarlyJobVars | undefined)?.item.jobId ?? '',
  });
  const joined = ids.filter(Boolean).sort().join('\n');
  return useMemo(() => new Set(joined ? joined.split('\n') : []), [joined]);
}

export function stateCounts(items: readonly EarlyJobItem[]) {
  return {
    late: items.filter((i) => i.state === 'LATE').length,
    /** Cancelled / failed with the $25 still filed — Traffic decides. */
    closed: items.filter((i) => i.jobClosed).length,
    tagged: items.filter((i) => i.state !== 'UNTAGGED').length,
  };
}
