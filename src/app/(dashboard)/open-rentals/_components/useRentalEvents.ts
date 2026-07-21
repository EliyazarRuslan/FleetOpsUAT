/* Rental movement-history data hook — separate from MovementHistory.tsx so
 * that component file exports only components (React Fast Refresh boundary). */

import { useQuery } from '@tanstack/react-query';

export interface RentalEvent {
  eventType: string;
  mileageReading: number | null;
  fuelLevel: string | null;
  performedByName: string | null;
  notes: string | null;
  createdAt: string;
  voucherRef?: string | null;
}

interface EventsResponse {
  success: boolean;
  data?: RentalEvent[];
  error?: string;
}

export function useRentalEvents(vehicleNumber: string | null, enabled = true) {
  return useQuery<EventsResponse>({
    queryKey: ['rental-events', vehicleNumber],
    queryFn: async () => {
      const res = await fetch(`/api/rentals/${encodeURIComponent(vehicleNumber ?? '')}/events`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to load movement history');
      }
      const json = (await res.json()) as EventsResponse;
      if (!json.success) throw new Error(json.error || 'Failed to load movement history');
      return json;
    },
    enabled: enabled && Boolean(vehicleNumber),
    staleTime: 30_000,
    retry: false,
  });
}
