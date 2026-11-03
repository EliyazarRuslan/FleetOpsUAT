'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { STANDBY_CATEGORIES } from '@/lib/standbyVehicles';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { UNCATEGORISED } from './statusVocabulary';

/**
 * Shared row actions for the Vehicle Availability & Replacement module:
 *
 * - MoveMenu: "Move to…" dropdown that sends a vehicle to any other tab
 *   (Replacement Pool or an availability register tab).
 * - StandbyVehButton: adds the vehicle to the shared Standby view
 *   (a pointer list — the vehicle stays where it is).
 */

const AVAILABILITY_TARGETS = [
  { value: 'CLOSE_RENTAL', label: 'Close rental' },
  { value: 'AVAILABLE', label: 'Available / ST / TD / Workshop' },
  { value: 'LOUST', label: 'LOUST' },
  { value: 'LONG_TERM', label: 'Long term' },
] as const;

/** Standby picker value for "no category" (the API takes an absent category). */
const NO_CATEGORY = '__none__';

function labelForTarget(target: string): string {
  if (target === 'pool') return `Replacement pool · ${UNCATEGORISED}`;
  if (target.startsWith('pool:')) return `Replacement pool · ${target.slice(5)}`;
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
    // Uncategorised), or 'pool:<Category>' to land in a specific band.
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

  const moveOptions = [
    ...(context.kind === 'availability'
      ? [
          { value: 'pool', label: `Replacement pool · ${UNCATEGORISED}` },
          ...(poolCategories ?? []).map((c) => ({ value: `pool:${c.name}`, label: `Replacement pool · ${c.name}` })),
        ]
      : []),
    ...availTargets.map((t) => ({ value: t.value, label: t.label })),
  ];
  const moveTitle = !canMove
    ? 'Not permitted for your role'
    : covering
      ? `Release ${context.vehicleNo} first — it is covering ${context.kind === 'pool' ? context.covering : ''}`
      : 'Send this vehicle to another tab — it will leave the current one';

  return (
    <>
    <span title={moveTitle} onClick={(e) => e.stopPropagation()} className="inline-block w-40">
      <Select
        aria-label={`Move ${context.vehicleNo} to another tab`}
        selectSize="compact"
        value=""
        placeholder={mutation.isPending ? 'Moving…' : 'Move to…'}
        disabled={mutation.isPending || covering || !canMove}
        options={moveOptions}
        onChange={(e) => { if (e.target.value) setPendingTarget(e.target.value); }}
      />
    </span>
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
 * "Standby…" picker — picking a category adds the vehicle to the Standby
 * tab already grouped (mirrors the workbook's band categories), so no second
 * step is needed. "Uncategorised" adds it without one; the tab can regroup later.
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
    <span title="Pick a category to show this vehicle on the Standby tab (it stays in this tab)" onClick={(e) => e.stopPropagation()} className="inline-block w-32">
      <Select
        aria-label={`Add ${vehicleNo} to the standby list`}
        selectSize="compact"
        value=""
        placeholder={mutation.isPending ? 'Adding…' : 'Standby…'}
        disabled={mutation.isPending}
        options={[...STANDBY_CATEGORIES.map((c) => ({ value: c, label: c })), { value: NO_CATEGORY, label: UNCATEGORISED }]}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked) mutation.mutate(picked === NO_CATEGORY ? '' : picked);
        }}
      />
    </span>
  );
}
