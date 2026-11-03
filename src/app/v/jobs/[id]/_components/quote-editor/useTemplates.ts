'use client';

import { useQuery } from '@tanstack/react-query';
import { vendorApi } from '@/lib/vendorPortal/client';

const TEMPLATES_STALE_MS = 5 * 60_000;

/** The vendor's last 20 line descriptions, for the description combobox. */
export function useTemplates(enabled: boolean): readonly string[] {
  const q = useQuery({
    queryKey: ['vendor', 'templates'],
    queryFn: ({ signal }) => vendorApi.get<string[]>('/api/vendor/templates', signal),
    staleTime: TEMPLATES_STALE_MS,
    enabled,
  });
  return q.data ?? [];
}
