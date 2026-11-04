'use client';

import { useQuery } from '@tanstack/react-query';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { isPreopenClear, type PreopenState } from '@/lib/preopen/guard';
import type { EnforcementMode } from '@/lib/preopen/types';
import { parseVehiclePlate } from '@/lib/vehiclePlate';

/** GET /api/pre-open/status data: the guard state plus the enforcement mode (null while clear). */
export type PreOpenHint = PreopenState & { mode: EnforcementMode | null };

async function fetchStatus(plate: string): Promise<PreOpenHint | null> {
  const res = await fetch(`/api/pre-open/status?plate=${encodeURIComponent(plate)}`);
  // 403 / 404 (no access, flag or schema off) simply mean "no hint to show".
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Pre-open status check returned ${res.status}`);
  const body = (await res.json()) as { data?: PreOpenHint };
  return body.data && !isPreopenClear(body.data.kind) ? body.data : null;
}

/**
 * Handover hint for a plate field: the plate's pre-open state when it is not
 * QC-passed for this handover, or null (clear, flag off, plate not yet valid,
 * or the check failed — the server still guards the handover itself).
 */
export function usePreOpenStatus(rawPlate: string | null | undefined): PreOpenHint | null {
  const plate = parseVehiclePlate(rawPlate ?? '');
  const enabled = preopenQcEnabledInBrowserBundle() && plate !== null;
  const { data } = useQuery({
    queryKey: ['preopen-status', plate],
    queryFn: () => fetchStatus(plate ?? ''),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
  return enabled ? (data ?? null) : null;
}
