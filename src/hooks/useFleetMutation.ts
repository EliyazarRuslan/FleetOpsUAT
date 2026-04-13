'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

interface StatusChangePayload {
  code: string;
  dateOut?: string | null;
  dateReadyToReturn?: string | null;
  workshopName?: string | null;
  replacementForVehicleId?: string | null;
  notes?: string | null;
}

interface OverridePayload {
  location?: string;
  cceOwner?: string;
  backupOwner?: string;
  workshopPreference?: string;
  notes?: string;
}

async function changeStatus(vehicleId: string, payload: StatusChangePayload) {
  const res = await fetch(`/api/fleet/${vehicleId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(err.error ?? 'Status change failed');
  }
  return res.json();
}

async function updateOverride(vehicleId: string, payload: OverridePayload) {
  const res = await fetch(`/api/fleet/${vehicleId}/override`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(err.error ?? 'Override update failed');
  }
  return res.json();
}

export function useStatusChange() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ vehicleId, payload }: { vehicleId: string; payload: StatusChangePayload }) =>
      changeStatus(vehicleId, payload),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-detail', variables.vehicleId] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    },
  });
}

export function useOverrideUpdate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ vehicleId, payload }: { vehicleId: string; payload: OverridePayload }) =>
      updateOverride(vehicleId, payload),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-detail', variables.vehicleId] });
    },
  });
}
