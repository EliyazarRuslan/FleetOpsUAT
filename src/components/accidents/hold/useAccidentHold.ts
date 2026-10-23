'use client';

import { useQuery } from '@tanstack/react-query';
import type { AccidentHold } from '@/lib/accidents/bookingHold';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';
import { parseVehiclePlate } from '@/lib/vehiclePlate';

async function fetchHold(plate: string): Promise<AccidentHold | null> {
  const res = await fetch(`/api/accidents/hold?plate=${encodeURIComponent(plate)}`);
  // 403 / 404 (no access, flag or schema off) simply mean "no hint to show".
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Accident hold check returned ${res.status}`);
  const body = (await res.json()) as { data?: AccidentHold };
  return body.data && body.data.level !== 'NONE' ? body.data : null;
}

/**
 * Booking-guard hint for a plate field: the open accident hold on `plate`, or
 * null (no hold, flag off, plate not yet valid, or the check failed — the
 * server still guards the booking itself).
 */
export function useAccidentHold(rawPlate: string | null | undefined): AccidentHold | null {
  const plate = parseVehiclePlate(rawPlate ?? '');
  const enabled = accidentSasEnabledInBrowserBundle() && plate !== null;
  const { data } = useQuery({
    queryKey: ['accident-hold', plate],
    queryFn: () => fetchHold(plate ?? ''),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
  return enabled ? (data ?? null) : null;
}
