'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { EarlyStartDecision } from '@/lib/claims/earlyStart';
import type { EarlyStartItem } from '@/server/claims/earlyStartList';

export type { EarlyStartItem };

export interface EarlyStartList {
  cutoff: string;
  amount: number;
  items: EarlyStartItem[];
}

type Filter = { date: string } | { jobId: string };

/** Own root key — NOT under ['detailing']: board-wide cache writers
 *  (autosave, run-order saves) treat every ['detailing', …] entry as a board
 *  payload. Live refresh comes from useSocketEvents' job:updated handler. */
export const EARLY_STARTS_KEY = ['early-starts'] as const;
const keyOf = (f: Filter) => [...EARLY_STARTS_KEY, 'date' in f ? `d:${f.date}` : `j:${f.jobId}`] as const;

/** The API's error text when it sent one, else the fallback. */
async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

async function fetchList(f: Filter): Promise<EarlyStartList> {
  const qs = 'date' in f ? `date=${encodeURIComponent(f.date)}` : `jobId=${encodeURIComponent(f.jobId)}`;
  const res = await fetch(`/api/detailing/early-starts?${qs}`);
  if (!res.ok) throw await errorOf(res, 'Failed to load early starts');
  const json = (await res.json()) as { data: EarlyStartList };
  return json.data;
}

export function useEarlyStarts(filter: Filter, enabled = true) {
  return useQuery({ queryKey: keyOf(filter), queryFn: () => fetchList(filter), staleTime: 15_000, enabled });
}

export interface DecideVars {
  item: EarlyStartItem;
  decision: EarlyStartDecision;
  note?: string;
}

async function postDecision({ item, decision, note }: DecideVars): Promise<void> {
  const res = await fetch('/api/detailing/early-starts/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId: item.jobId, visitSeq: item.visitSeq, mobileUserId: item.mobileUserId, decision, note }),
  });
  if (!res.ok) throw await errorOf(res, 'Decision not saved');
}

const who = (i: EarlyStartItem) => i.ccrName ?? i.ccrEmail ?? 'CCR';

/** Authorize / decline. Not optimistic — the server re-checks the cap and eligibility. */
export function useDecideEarlyStart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: postDecision,
    onSuccess: (_d, { item, decision }) => {
      toast.success(decision === 'AUTHORIZED' ? `$25 authorized for ${who(item)}` : `Early-start $25 declined for ${who(item)}`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Decision not saved', 6000),
    onSettled: (_d, _e, { item }) => {
      void qc.invalidateQueries({ queryKey: EARLY_STARTS_KEY });
      void qc.invalidateQueries({ queryKey: ['job-claims', item.jobId] });
    },
  });
}

const HHMM = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });

export const sgTime = (iso: string | null): string => (iso ? HHMM.format(new Date(iso)) : '—');

export function stateCounts(items: readonly EarlyStartItem[]) {
  return {
    pending: items.filter((i) => i.state === 'PENDING').length,
    authorized: items.filter((i) => i.state === 'AUTHORIZED').length,
  };
}
