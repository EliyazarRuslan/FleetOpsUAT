'use client';

import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { TowVendorDto } from '@/lib/mobile/types';

/** Active tow vendor names (Settings → Tow Vendors) — datalist suggestions. */
export function useTowVendorNames(): string[] {
  const { data: vendors = [] } = useQuery<TowVendorDto[], Error>({
    queryKey: ['mobile-tow-vendors'],
    queryFn: ({ signal }) => mobileApi.get<TowVendorDto[]>('/api/mobile/tow-vendors', signal),
    staleTime: 5 * 60 * 1000,
  });
  return vendors.map((v) => v.name);
}
