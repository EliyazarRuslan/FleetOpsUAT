'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { STANDBY_CATEGORIES } from '@/lib/standbyVehicles';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { useModulePermissions } from '@/hooks/useModulePermissions';

/**
 * Shared row actions for the Vehicle Availability & Replacement module:
 *
 * - MoveMenu: "Move to…" dropdown that sends a vehicle to any other tab
 *   (Replacement Pool or an availability register tab).
 * - StandbyVehButton: adds the vehicle to the shared Standby Vehicle view
 *   (a pointer list — the vehicle stays where it is).
 */

const AVAILABILITY_TARGETS = [
  { value: 'CLOSE_RENTAL', label: 'Close Rental' },
  { value: 'AVAILABLE', label: 'Available / ST / TD / Workshop' },
  { value: 'LOUST', label: 'LOUST' },
  { value: 'LONG_TERM', label: 'Long Term' },
] as const;

function labelForTarget(target: string): string {
  if (target === 'pool') return 'Replacement Pool';
  if (target.startsWith('pool:')) return `Replacement Pool · ${target.slice(5)}`;
  return AVAILABILITY_TARGETS.find((t) => t.value === target)?.label ?? target;
}

type MoveContext =
  | { kind: 'availability'; id: number; vehicleNo: string; sourceTab: string }
  | { kind: 'pool'; id: string; vehicleNo: string; covering?: string | null };

async function postJson(url: string, body: unknown): Promise<{ vehicle?: string; targetLabel?: string }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Move failed');
  }
  const json = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(json.error || 'Move failed');
  return json.data ?? {};
}

export function MoveMenu({ context }: { context: MoveContext }) {
  const queryClient = useQueryClient();
  // Only availability rows can move INTO the pool, so only they need the list.
  const { data: poolCategories } = usePoolCategories();
  const canMove = useModulePermissions('vehicle-availability').canDo('move');
  // Target picked in the select, awaiting confirmation.
  const [pendingTarget, setPendingTarget] = useState<string | null>(null);

  const mutation = useMutation({
    // target encodes the destination: an availability tab code, 'pool' (→
    // Unallocated), or 'pool:<Category>' to land in a specific band.
    mutationFn: async (target: string) => {
      if (context.kind === 'pool') {
        return postJson('/api/fleet/replacements/move-to-availability', { id: context.id, targetTab: target });
      }
      if (target === 'pool' || target.startsWith('pool:')) {
        const category = target.startsWith('pool:') ? target.slice(5) : undefined;
        return postJson('/api/vehicle-availability/move-to-pool', { id: context.id, ...(category && { category }) });
      }
      return postJson('/api/vehicle-availability/move', { id: context.id, targetTab: target });
    },
    onSuccess: (data, target) => {
      setPendingTarget(null);
      const label = labelForTarget(target);
      toast.success(`${data.vehicle ?? context.vehicleNo} moved to ${label}`);
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      queryClient.invalidateQueries({ queryKey: ['pool-categories'] }); // all scopes
      queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const covering = context.kind === 'pool' && Boolean(context.covering);
  const availTargets =
    context.kind === 'pool'
      ? AVAILABILITY_TARGETS
      : AVAILABILITY_TARGETS.filter((t) => t.value !== context.sourceTab);

  return (
    <>
    <select
      value=""
      aria-label={`Move ${context.vehicleNo} to another tab`}
      disabled={mutation.isPending || covering || !canMove}
      title={
        !canMove
          ? 'Not permitted for your role'
          : covering
            ? `Release ${context.vehicleNo} first — it is covering ${context.kind === 'pool' ? context.covering : ''}`
            : 'Send this vehicle to another tab — it will leave the current one'
      }
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const target = e.target.value;
        if (!target) return;
        e.target.value = '';
        setPendingTarget(target);
      }}
      className="interactive h-7 rounded-md border border-neutral-200 bg-white px-2 text-xs font-semibold text-charcoal hover:border-charcoal disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
    >
      <option value="">{mutation.isPending ? 'Moving…' : 'Move to…'}</option>
      {context.kind === 'availability' && (
        <optgroup label="Replacement pool">
          <option value="pool">Pool · Unallocated</option>
          {(poolCategories ?? []).map((c) => (
            <option key={c.name} value={`pool:${c.name}`}>
              Pool · {c.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Availability tabs">
        {availTargets.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </optgroup>
    </select>
    <ConfirmDialog
      open={pendingTarget !== null}
      onClose={() => setPendingTarget(null)}
      onConfirm={() => { if (pendingTarget) mutation.mutate(pendingTarget); }}
      variant="warning"
      title={`Move ${context.vehicleNo} to ${pendingTarget ? labelForTarget(pendingTarget) : ''}?`}
      description="It will leave the current tab."
      confirmLabel="Move vehicle"
      loading={mutation.isPending}
    />
    </>
  );
}

/**
 * "Standby Veh" dropdown — picking a group adds the vehicle to the Standby
 * Vehicle tab already grouped (mirrors the workbook's band categories), so
 * no second categorisation step is needed. "No group" lands in
 * Uncategorised; the tab can regroup later.
 */
export function StandbyVehButton({ vehicleNo, source }: { vehicleNo: string; source: string }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (category: string) => {
      const res = await fetch('/api/standby-vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicleNo, source, ...(category && { category }) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to add to standby');
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Failed to add to standby');
      return json.data as { alreadyListed: boolean };
    },
    onSuccess: (data, category) => {
      if (data.alreadyListed) toast.info(`${vehicleNo} is already on the Standby Vehicle list`);
      else toast.success(`${vehicleNo} added to Standby Vehicle${category ? ` · ${category}` : ''}`);
      queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <select
      value=""
      aria-label={`Add ${vehicleNo} to the standby list`}
      disabled={mutation.isPending}
      title="Pick a group to show this vehicle on the Standby tab (it stays in this tab)"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const category = e.target.value === '__none__' ? '' : e.target.value;
        if (!e.target.value) return;
        e.target.value = '';
        mutation.mutate(category);
      }}
      className="interactive h-7 w-28 rounded-md border border-neutral-200 bg-white px-2 text-xs font-semibold text-charcoal hover:border-charcoal disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
    >
      <option value="">{mutation.isPending ? 'Adding…' : 'Standby Veh…'}</option>
      {STANDBY_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
      <option value="__none__">No group</option>
    </select>
  );
}
