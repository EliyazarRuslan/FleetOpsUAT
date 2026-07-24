'use client';

import { useQuery } from '@tanstack/react-query';

interface MePermissions {
  success: boolean;
  data?: {
    editableFields?: Record<string, string[]>;
    moduleAccess?: Record<string, { canView: boolean; canCreate: boolean }>;
  };
}

/**
 * The current user's editable fields for one module, from /api/me/permissions
 * (mirrors the server's deny-by-default enforcement). Returns null while
 * loading / on error — callers should treat null as "unknown, don't grey out"
 * since the server enforces regardless.
 */
export function useEditableFields(module: string): Set<string> | null {
  const { data } = useQuery<MePermissions>({
    queryKey: ['me-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/me/permissions');
      if (!res.ok) throw new Error('Failed to load permissions');
      return res.json();
    },
    staleTime: 60_000,
  });

  const fields = data?.success ? data.data?.editableFields?.[module] : undefined;
  return fields ? new Set(fields) : null;
}
