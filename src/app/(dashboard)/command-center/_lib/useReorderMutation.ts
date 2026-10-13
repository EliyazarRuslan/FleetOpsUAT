'use client';

import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { reorderSlotLabel } from '@/lib/slotReorder';
import type { DetailingResponse } from './types';
import { applySlotOrder } from './slotReorderState';

export interface ReorderVars {
  orderedIds: string[];
  movedId: string;
}

interface ReorderContext {
  snapshot: [QueryKey, DetailingResponse | undefined][];
}

async function patchReorder(date: string, slot: string, vars: ReorderVars): Promise<void> {
  const res = await fetch('/api/detailing/reorder', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, slot, ...vars }),
  });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'Could not save the new order');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Could not save the new order');
}

/**
 * Persist a slot's run order. Optimistic across every cached board of the
 * date (each PIC/search variant): snapshot → apply → roll back with a toast
 * on failure; always refetch afterwards so the server order wins.
 */
export function useReorderMutation(date: string, slot: string) {
  const queryClient = useQueryClient();
  const boardKey = ['detailing', date];
  return useMutation<void, Error, ReorderVars, ReorderContext>({
    mutationFn: (vars) => patchReorder(date, slot, vars),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: boardKey });
      const snapshot = queryClient.getQueriesData<DetailingResponse>({ queryKey: boardKey });
      queryClient.setQueriesData<DetailingResponse>({ queryKey: boardKey }, (old) => applySlotOrder(old, slot, vars.orderedIds));
      return { snapshot };
    },
    onError: (err, _vars, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) queryClient.setQueryData(key, data);
      toast.error(`${reorderSlotLabel(slot)} order not saved — ${err.message}`, 5000);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['detailing'] }),
  });
}
