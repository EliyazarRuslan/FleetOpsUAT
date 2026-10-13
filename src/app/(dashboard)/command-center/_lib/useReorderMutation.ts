'use client';

import { useMutation, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { DetailingResponse } from './types';
import { applySlotOrder } from './slotReorderState';
import {
  applyLaneRanksToBoard,
  applyLaneRanksToWaitlist,
  reorderBody,
  targetLabel,
  type ReorderTarget,
  type WaitlistResponse,
} from './laneReorderCache';
import type { RunOrderSave } from './useRunOrder';

export type { ReorderTarget } from './laneReorderCache';

export type ReorderVars = RunOrderSave;

interface ReorderContext {
  snapshot: [QueryKey, unknown][];
}

const WAITLIST_KEY = ['detailing-waitlist'];

async function patchReorder(target: ReorderTarget, vars: ReorderVars): Promise<void> {
  const res = await fetch('/api/detailing/reorder', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reorderBody(target, vars.orderedIds, vars.movedId)),
  });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'Could not save the new order');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Could not save the new order');
}

/** The cached queries this save rewrites optimistically. */
function cachedKeys(target: ReorderTarget): QueryKey[] {
  // A slot belongs to one date; a section's rows sit on every board (and
  // the Wait List has its own query).
  return target.kind === 'slot' ? [['detailing', target.date]] : [['detailing'], WAITLIST_KEY];
}

function applyOptimistic(client: QueryClient, target: ReorderTarget, vars: ReorderVars): void {
  if (target.kind === 'slot') {
    client.setQueriesData<DetailingResponse>({ queryKey: ['detailing', target.date] }, (old) => applySlotOrder(old, target.slot, vars.orderedIds));
    return;
  }
  client.setQueriesData<DetailingResponse>({ queryKey: ['detailing'] }, (old) => applyLaneRanksToBoard(old, vars.fullOrder));
  client.setQueriesData<WaitlistResponse>({ queryKey: WAITLIST_KEY }, (old) => applyLaneRanksToWaitlist(old, vars.fullOrder));
}

function refetchAfter(client: QueryClient, target: ReorderTarget): Promise<unknown> {
  const board = client.invalidateQueries({ queryKey: ['detailing'] });
  return target.kind === 'slot' ? board : Promise.all([board, client.invalidateQueries({ queryKey: WAITLIST_KEY })]);
}

/**
 * Persist a list's run order. Optimistic across every cached copy (each
 * PIC/search variant of the board, the Wait List): snapshot → apply → roll
 * back with a toast on failure; always refetch afterwards so the server
 * order wins (the drop's pending order holds until that refetch lands).
 */
export function useReorderMutation(target: ReorderTarget) {
  const queryClient = useQueryClient();
  return useMutation<void, Error, ReorderVars, ReorderContext>({
    mutationFn: (vars) => patchReorder(target, vars),
    onMutate: async (vars) => {
      const keys = cachedKeys(target);
      await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
      const snapshot = keys.flatMap((queryKey) => queryClient.getQueriesData({ queryKey }));
      applyOptimistic(queryClient, target, vars);
      return { snapshot };
    },
    onError: (err, _vars, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) queryClient.setQueryData(key, data);
      toast.error(`${targetLabel(target)} order not saved — ${err.message}`, 5000);
    },
    onSettled: () => refetchAfter(queryClient, target),
  });
}

/** `save` for useRunOrder, backed by one reorder mutation. */
export function useRunOrderSave(target: ReorderTarget) {
  const mutation = useReorderMutation(target);
  return (vars: RunOrderSave, onSettled: () => void) => mutation.mutate(vars, { onSettled });
}
