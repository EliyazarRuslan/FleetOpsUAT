'use client';

import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type {
  AvailabilityResponse,
  AvailabilityVehicle,
  Candidate,
  ChainInfo,
  CoverMode,
  PoolResponse,
  PoolVehicle,
  SourceTab,
} from './types';
import {
  isAssignable,
  toAvailCandidate,
  toLoustCandidate,
  toLtCandidate,
  toPoolCandidate,
  useOnCoverCandidates,
} from './candidates';

type OnAssigned = (vehicle: string, details?: { makeModel: string | null; location: string | null }) => void;

/* ── Data hooks — candidate registers, cover chain, assign mutations ────── */

// Stable empties so the on-cover merge does not re-run on every render.
const NO_POOL_ROWS: PoolVehicle[] = [];
const NO_AVAIL_ROWS: AvailabilityVehicle[] = [];

/** The candidate registers (pool, availability, LOUST, long term, on cover), mapped to rows, with per-tab loading/error. */
export function useCandidateSources(): {
  rows: Record<SourceTab, Candidate[]>;
  loading: Record<SourceTab, boolean>;
  error: Record<SourceTab, boolean>;
} {
  const pool = useQuery<PoolResponse>({
    queryKey: ['replacements', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements`);
      if (!res.ok) throw new Error('Failed to load pool');
      return res.json();
    },
  });

  // Vehicle Availability register — only rows on an assignable status
  // (Available, or Interim cover that can be redeployed).
  const avail = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'available', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=available`);
      if (!res.ok) throw new Error('Failed to load availability');
      return res.json();
    },
  });

  // LOUST tab of the register — same assignable filter as Vehicle Availability.
  const loust = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'loust', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=loust`);
      if (!res.ok) throw new Error('Failed to load LOUST');
      return res.json();
    },
  });

  // Long Term register — whole tab (long-term vehicles are mostly on hire, so
  // there is no 'Available' status to filter on; the CCE judges suitability).
  const lt = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'long-term'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=long-term`);
      if (!res.ok) throw new Error('Failed to load long term register');
      return res.json();
    },
  });

  // Already on cover — so VEH12, out for Veh 1, can be picked for Veh 2 too.
  // Same two fetches as the pool / availability tabs, filtered the other way.
  // LOUST rows out on Replacement count as on cover too.
  const availAndLoust = useMemo(
    () => [...(avail.data?.data ?? NO_AVAIL_ROWS), ...(loust.data?.data ?? NO_AVAIL_ROWS)],
    [avail.data, loust.data],
  );
  const onCover = useOnCoverCandidates(pool.data?.data ?? NO_POOL_ROWS, availAndLoust);

  return {
    rows: {
      pool: (pool.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toPoolCandidate),
      availability: (avail.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toAvailCandidate),
      loust: (loust.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toLoustCandidate),
      'long-term': (lt.data?.data ?? []).map(toLtCandidate),
      'on-cover': onCover,
    },
    loading: {
      pool: pool.isLoading,
      availability: avail.isLoading,
      loust: loust.isLoading,
      'long-term': lt.isLoading,
      'on-cover': pool.isLoading || avail.isLoading || loust.isLoading,
    },
    error: {
      pool: pool.isError,
      availability: avail.isError,
      loust: loust.isError,
      'long-term': lt.isError,
      'on-cover': pool.isError || avail.isError || loust.isError,
    },
  };
}

/**
 * Chain context: is the target already covered? (target may itself be a
 * covering vehicle — the API resolves the root). Drives the takeover banner
 * and the swap controls.
 */
export function useCoverChain(sourceVehicleNumber: string): ChainInfo | undefined {
  const { data } = useQuery<{ success: boolean; data: ChainInfo }>({
    queryKey: ['replacement-cover', sourceVehicleNumber],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements/cover?vehicle=${encodeURIComponent(sourceVehicleNumber)}`);
      if (!res.ok) throw new Error('Failed to load cover');
      return res.json();
    },
    staleTime: 10_000,
  });
  return data?.data;
}

interface AssignRequest {
  sourceVehicleNumber: string;
  detailingJobId?: string | null;
  reasonPayload: Record<string, unknown>;
  isSwap: boolean;
  releasedStatus: string;
  onClose: () => void;
  onAssigned?: OnAssigned;
}

interface AssignArgs {
  id: string | number;
  coverMode?: CoverMode;
}

/** Pool + availability assign mutations behind one `assign(row)` entry point. */
export function useAssignReplacement({
  sourceVehicleNumber,
  detailingJobId,
  reasonPayload,
  isSwap,
  releasedStatus,
  onClose,
  onAssigned,
}: AssignRequest): { assign: (row: Candidate, coverMode?: CoverMode) => void; assigning: boolean } {
  const queryClient = useQueryClient();

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['replacements'] });
    queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
    queryClient.invalidateQueries({ queryKey: ['command-center'] });
    queryClient.invalidateQueries({ queryKey: ['detailing'] });
  };

  const postAssign = async (url: string, method: string, { id, coverMode }: AssignArgs) => {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        replacementFor: sourceVehicleNumber,
        ...(detailingJobId ? { detailingJobId } : {}),
        ...reasonPayload,
        ...(coverMode ? { coverMode } : {}),
        ...((isSwap || coverMode === 'swap') && { releasedStatus }),
      }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error((errJson as { error?: string }).error || 'Assign failed');
    }
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Assign failed');
    return json;
  };

  const onAssignSuccess = () => {
    invalidateAll();
    toast.success(`Assigned replacement to ${sourceVehicleNumber}`);
    onClose();
  };

  const assignPoolMutation = useMutation({
    mutationFn: (args: AssignArgs) => postAssign('/api/fleet/replacements', 'PATCH', args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      onAssignSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const assignAvailabilityMutation = useMutation({
    mutationFn: (args: AssignArgs) =>
      postAssign('/api/vehicle-availability/assign-replacement', 'POST', args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      onAssignSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const assign = (row: Candidate, coverMode?: CoverMode) => {
    const notify = () => {
      if (row.vehicle) onAssigned?.(row.vehicle, { makeModel: row.makeModel, location: row.location });
    };
    if (row.source === 'pool') {
      assignPoolMutation.mutate({ id: String(row.assignId), coverMode }, { onSuccess: notify });
    } else {
      assignAvailabilityMutation.mutate({ id: Number(row.assignId), coverMode }, { onSuccess: notify });
    }
  };

  return {
    assign,
    assigning: assignPoolMutation.isPending || assignAvailabilityMutation.isPending,
  };
}

