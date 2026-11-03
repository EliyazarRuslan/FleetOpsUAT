import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { filtersToParams, type ChecksFilters } from './urlState';
import type { VehicleCheckDetail, VehicleChecksPage } from './types';

async function getData<T>(url: string, whatFailed: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(failed?.error ?? `${whatFailed} (${res.status})`);
  }
  const body = (await res.json()) as { success?: boolean; data?: T; error?: string };
  if (!body.success || body.data === undefined) throw new Error(body.error ?? whatFailed);
  return body.data;
}

/** One page of checks; keeps the last page on screen while the next loads; refetches on focus. */
export function useVehicleChecks(filters: ChecksFilters) {
  const qs = filtersToParams(filters).toString();
  return useQuery({
    queryKey: ['vehicle-checks', qs],
    queryFn: () => getData<VehicleChecksPage>(`/api/vehicle-checks${qs ? `?${qs}` : ''}`, "Couldn't load vehicle checks"),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  });
}

export function useVehicleCheck(id: string | null) {
  return useQuery({
    queryKey: ['vehicle-check', id],
    queryFn: () => getData<VehicleCheckDetail>(`/api/vehicle-checks/${encodeURIComponent(id!)}`, "Couldn't load this check"),
    enabled: id !== null,
    refetchOnWindowFocus: true,
  });
}
