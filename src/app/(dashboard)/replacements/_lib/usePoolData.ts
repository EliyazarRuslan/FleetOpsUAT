'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useDebounced } from '@/hooks/useDebounced';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import type { ReplacementVehicle, Stats } from '../_components/poolTypes';

export interface PoolResponse {
  success: boolean;
  data: ReplacementVehicle[];
  stats: Stats;
}

async function fetchPool(status: string, q: string): Promise<PoolResponse> {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q) params.set('q', q);
  const res = await fetch(`/api/fleet/replacements?${params}`);
  if (!res.ok) throw new Error(`Failed to load replacements (HTTP ${res.status})`);
  return res.json();
}

async function patchPool(body: Record<string, unknown>): Promise<void> {
  const res = await fetch('/api/fleet/replacements', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    // Surface the server's reason (e.g. an accident hold on the picked vehicle).
    const err: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Save failed');
  }
}

async function postReleaseRoot(p: { vehicle: string; root: string; releasedStatus: string }) {
  const res = await fetch('/api/fleet/replacements/release-root', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
  });
  if (!res.ok) {
    const err: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Release failed');
  }
  const json: { success?: boolean; error?: string; data?: unknown } = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(json.error || 'Release failed');
  return json.data as { remainingRoots: string[]; fullyReleased: boolean };
}

/** Pool list query (server-side status + debounced search). */
export function usePoolQuery(statusFilter: string, search: string) {
  const debouncedSearch = useDebounced(search, 350);
  return useQuery<PoolResponse>({
    queryKey: ['replacements', statusFilter, debouncedSearch],
    queryFn: () => fetchPool(statusFilter, debouncedSearch),
  });
}

/** Inline edits staged for the SaveBar, plus field / action permissions. */
export function usePoolEdits() {
  const edits = useStagedEdits({
    queryKey: ['replacements'],
    patchRow: (id, fields) => patchPool({ id, ...fields }),
    applyOptimistic: (old, id, field, value) => {
      const d = old as { data: ReplacementVehicle[] } | undefined;
      if (!d) return old;
      return { ...d, data: d.data.map((v) => (v.id === id ? { ...v, [field]: value } : v)) };
    },
  });
  useUnsavedGuard(edits.isDirty);
  // null = permissions loading/unknown → editable (the server enforces regardless).
  const editableFields = useEditableFields('vehicle-availability');
  const canEdit = useCallback((field: string) => editableFields === null || editableFields.has(field), [editableFields]);
  const { canCreate, canDo } = useModulePermissions('vehicle-availability');
  return { edits, canEdit, canCreate, canAssign: canDo('assign-replacement'), canExport: canDo('export') };
}

/**
 * Assign flow — an immediate write (not staged): sets `replacementFor` on the
 * picked pool vehicle, then leaves assign mode.
 */
export function usePoolAssign(assignVehicle: string | null, onDone: () => void) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, value }: { id: string; value: string }) => patchPool({ id, replacementFor: value }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replacements'] }),
    onError: (err: Error) => toast.error(err.message),
  });
  const { mutate } = mutation;
  const onAssign = useCallback((poolVehicleId: string) => {
    if (!assignVehicle) return;
    mutate({ id: poolVehicleId, value: assignVehicle }, { onSuccess: onDone });
  }, [assignVehicle, mutate, onDone]);
  const assigningId = mutation.isPending ? mutation.variables?.id ?? null : null;
  return { onAssign, assigningId };
}

/** Release one contract vehicle from a cover; the last release frees the cover. */
export function usePoolRelease() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: postReleaseRoot,
    onSuccess: (data, p) => {
      toast.success(data.fullyReleased ? `${p.vehicle} released` : `${p.vehicle} no longer covers ${p.root}`);
      for (const key of ['replacements', 'replacement-cover-loads', 'replacement-chains', 'vehicle-availability']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const { mutate } = mutation;
  return useCallback(
    (vehicle: string, root: string, releasedStatus: string) => mutate({ vehicle, root, releasedStatus }),
    [mutate],
  );
}

/** Delete a managed pool category; its vehicles move to Uncategorised server-side. */
export function usePoolCategoryDelete() {
  const queryClient = useQueryClient();
  return useCallback(async (name: string) => {
    const res = await fetch(`/api/pool-categories?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) {
      const err: { error?: string } = await res.json().catch(() => ({}));
      toast.error(err.error || 'Delete failed');
      return;
    }
    const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
    if (!json.success) {
      toast.error(json.error || 'Delete failed');
      return;
    }
    toast.success(`Category "${name}" deleted`);
    void queryClient.invalidateQueries({ queryKey: ['pool-categories'] });
    void queryClient.invalidateQueries({ queryKey: ['replacements'] });
  }, [queryClient]);
}
