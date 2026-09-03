import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import { LOCATE_MIN_CHARS, type LocateHit } from '@/lib/vehicleLocate';

interface LocateResponse {
  success: boolean;
  data?: LocateHit[];
  error?: string;
}

/** Debounced cross-tab plate lookup; idle until the query is long enough. */
export function useVehicleLocate(rawQuery: string) {
  const q = useDebounced(rawQuery.trim(), 350);
  const enabled = q.length >= LOCATE_MIN_CHARS;
  const query = useQuery<LocateHit[]>({
    queryKey: ['vehicle-locate', q],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability/locate?q=${encodeURIComponent(q)}`);
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as LocateResponse;
        throw new Error(failed.error ?? `HTTP ${res.status}`);
      }
      const body = (await res.json()) as LocateResponse;
      if (!body.success) throw new Error(body.error ?? 'Search failed');
      return body.data ?? [];
    },
  });
  return { ...query, q, enabled };
}
