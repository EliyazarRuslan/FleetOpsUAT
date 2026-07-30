'use client';

import { useQuery } from '@tanstack/react-query';

interface ModulePerms {
  canView: boolean;
  canCreate: boolean;
  actions: string[] | null;
}

interface MePermissions {
  success: boolean;
  data?: {
    mode?: 'legacy' | 'v2' | 'super_admin';
    editableFields?: Record<string, string[]>;
    modules?: Record<string, ModulePerms>;
  };
}

export interface ModulePermissions {
  /** null = still loading/unknown — don't grey out, the server enforces. */
  loaded: boolean;
  canView: boolean;
  canCreate: boolean;
  /** Field edit — deny-by-default once loaded. */
  canEdit: (field: string) => boolean;
  /** Button/action execute. Unknown (legacy mode or loading) → true, so
   *  buttons stay usable and the server remains the enforcer. */
  canDo: (action: string) => boolean;
}

/**
 * The current user's full permission set for one module (view / create /
 * field edit / actions) from /api/me/permissions, mirroring server
 * enforcement. Superset of useEditableFields — use this for gating buttons.
 */
export function useModulePermissions(module: string): ModulePermissions {
  const { data } = useQuery<MePermissions>({
    queryKey: ['me-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/me/permissions');
      if (!res.ok) throw new Error('Failed to load permissions');
      return res.json();
    },
    staleTime: 60_000,
  });

  const mod = data?.success ? data.data?.modules?.[module] : undefined;
  const editable = data?.success ? data.data?.editableFields?.[module] : undefined;
  const editableSet = editable ? new Set(editable) : null;

  return {
    loaded: mod !== undefined,
    canView: mod?.canView ?? true,
    canCreate: mod?.canCreate ?? true,
    canEdit: (field: string) => (editableSet ? editableSet.has(field) : true),
    canDo: (action: string) => (mod?.actions ? mod.actions.includes(action) : true),
  };
}
