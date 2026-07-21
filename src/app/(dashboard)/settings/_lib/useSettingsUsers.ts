'use client';

import { useQuery } from '@tanstack/react-query';
import type { UserRow } from './types';

export interface SettingsUsersResponse {
  success: boolean;
  data: UserRow[];
  moduleAccess?: Record<string, string[]>;
  error?: string;
}

/** Shared `settings-users` query — single queryFn reference + staleTime so
 *  UsersSection and CcrSrtSection never double-fetch or diverge. */
export function useSettingsUsers() {
  return useQuery<SettingsUsersResponse>({
    queryKey: ['settings-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/users');
      if (!res.ok) throw new Error('Failed to load users');
      return res.json();
    },
    staleTime: 30_000,
  });
}
