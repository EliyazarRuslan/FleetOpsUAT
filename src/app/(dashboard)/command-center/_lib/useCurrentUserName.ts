'use client';

import { useQuery } from '@tanstack/react-query';

/** Resolves the logged-in user's display name (full_name -> email -> ''). */
export function useCurrentUserName(): string {
  const { data } = useQuery<{ success: boolean; user?: { full_name?: string; email?: string } }>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.user?.full_name || data?.user?.email || '';
}
