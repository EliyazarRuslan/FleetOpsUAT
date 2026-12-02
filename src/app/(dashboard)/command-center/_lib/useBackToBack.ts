'use client';

// Office Back-To-Back data for the Command Center: the OPEN rows behind the
// "Needs you" chip, one job's rows for its detail panel, and the two office
// actions (A collected separately, Undo). A database without the ledger
// table answers 503 — treated as "no rows", so nothing shows.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { withBackToBackFlags } from '@/components/command-center/needsYou';
import type { BackToBackOfficeRow } from '@/lib/backToBack/office';

export const BACK_TO_BACK_QUERY_KEY = ['back-to-back'] as const;

const EMPTY: readonly BackToBackOfficeRow[] = [];

/** Set (true) once the API answered 503: the ledger table is not there this session. */
export const BACK_TO_BACK_NOT_SET_UP_KEY = [...BACK_TO_BACK_QUERY_KEY, 'not-set-up'] as const;

async function fetchRows(query: string, onNotSetUp?: () => void): Promise<BackToBackOfficeRow[]> {
  const res = await fetch(`/api/back-to-back?${query}`);
  // Not set up yet (503) or not allowed (403): nothing to show.
  if (res.status === 503) onNotSetUp?.();
  if (res.status === 503 || res.status === 403) return [];
  if (!res.ok) throw new Error('Failed to load Back-To-Back');
  const json = (await res.json()) as { success?: boolean; data?: BackToBackOfficeRow[] };
  return Array.isArray(json.data) ? json.data : [];
}

/** Every OPEN row (whatever its B job's status), longest pending first. */
export function useOpenBackToBack(): readonly BackToBackOfficeRow[] {
  const { data } = useQuery({
    queryKey: [...BACK_TO_BACK_QUERY_KEY, 'open'],
    queryFn: () => fetchRows('status=OPEN'),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  return data ?? EMPTY;
}

/** Source and B job ids of the given rows. */
export function backToBackJobIds(rows: readonly BackToBackOfficeRow[]): Set<string> {
  return new Set(rows.flatMap((r) => [r.sourceJobId, r.bJobId ?? '']).filter(Boolean));
}

/**
 * The board's view of the OPEN rows: the list behind the Needs-you chip, and
 * `markLane` to flag a lane's source / B jobs for the chip's filter.
 */
export function useBackToBackBoard() {
  const open = useOpenBackToBack();
  const ids = useMemo(() => backToBackJobIds(open), [open]);
  const markLane = <T extends { id: string }>(jobs: T[]) => withBackToBackFlags(jobs, ids);
  return { open, markLane };
}

/**
 * Rows where the job is the source (R's job) or the B job. After one 503 ("not
 * set up") the answer is remembered on the query client for the session, so
 * expanding other jobs does not ask again.
 */
export function useJobBackToBack(jobId: string) {
  const queryClient = useQueryClient();
  const notSetUp = queryClient.getQueryData<boolean>(BACK_TO_BACK_NOT_SET_UP_KEY) === true;
  return useQuery({
    queryKey: [...BACK_TO_BACK_QUERY_KEY, 'job', jobId],
    queryFn: () => fetchRows(`jobId=${encodeURIComponent(jobId)}`, () => {
      queryClient.setQueryData(BACK_TO_BACK_NOT_SET_UP_KEY, true);
    }),
    enabled: !notSetUp,
    retry: false,
    staleTime: 15_000,
  });
}

export type BackToBackAction = 'collected-separately' | 'undo';

export interface BackToBackActionInput {
  id: number;
  action: BackToBackAction;
  /** Undo: the reason (required). Collected separately: an optional note. */
  text: string;
}

async function postAction({ id, action, text }: BackToBackActionInput): Promise<void> {
  const body = action === 'undo' ? { reason: text } : text ? { note: text } : {};
  const res = await fetch(`/api/back-to-back/${id}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error || 'Could not save. Try again.');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (json.success === false) throw new Error(json.error || 'Could not save. Try again.');
}

/** Run an office action, then refresh the chip, the panels and the board. */
export function useBackToBackAction(onDone?: (input: BackToBackActionInput) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postAction,
    onSuccess: async (_data, input) => {
      onDone?.(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BACK_TO_BACK_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] }),
      ]);
    },
  });
}
