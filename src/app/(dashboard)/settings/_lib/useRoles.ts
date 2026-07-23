'use client';

import { useQuery } from '@tanstack/react-query';
import { ROLES, humanizeRole } from './types';

export interface RoleEntry {
  key: string;
  label?: string;
  builtIn: boolean;
  /** Built-in role hidden from the admin UI (cosmetic — holders keep access). */
  hidden?: boolean;
}

/** Display label for a role entry — custom roles carry their own label,
 *  built-ins go through humanizeRole. */
export function roleLabel(r: RoleEntry): string {
  return r.builtIn || !r.label ? humanizeRole(r.key) : r.label;
}

/** All roles (built-in + admin-created custom) from /api/settings/roles.
 *  Falls back to the hardcoded built-in list while loading / on error so
 *  role pickers never render empty. */
export function useRoles(): { roles: RoleEntry[]; isLoading: boolean } {
  const { data, isLoading } = useQuery<{ success: boolean; data: RoleEntry[] }>({
    queryKey: ['settings-roles'],
    queryFn: async () => {
      const res = await fetch('/api/settings/roles');
      if (!res.ok) throw new Error('Failed to load roles');
      return res.json();
    },
    staleTime: 60_000,
  });

  const roles = data?.success && data.data.length > 0
    ? data.data
    : ROLES.map((key) => ({ key, builtIn: true }));

  return { roles, isLoading };
}
