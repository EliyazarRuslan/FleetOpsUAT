'use client';

import { useQuery } from '@tanstack/react-query';
import { currentUserNameFrom, type AuthMePayload } from './currentUserName';

/** Resolves the logged-in user's display name (full_name -> email -> ''). */
export function useCurrentUserName(): string {
  const { data } = useQuery<AuthMePayload>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return currentUserNameFrom(data);
}
