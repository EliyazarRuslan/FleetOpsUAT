'use client';

import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';

/** GBCR workshop partner labels (Settings → Workshops) — datalist suggestions. */
export function useWorkshopList(): string[] {
  const { data: workshops = [] } = useQuery<string[], Error>({
    queryKey: ['mobile-workshops'],
    queryFn: ({ signal }) => mobileApi.get<string[]>('/api/mobile/workshops', signal),
    staleTime: 5 * 60 * 1000,
  });
  return workshops;
}
