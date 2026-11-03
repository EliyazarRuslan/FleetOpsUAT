'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { withoutKeys, type StagedFlags } from '../../_lib/staging';
import {
  countStagedGrants,
  overlayGrants,
  stageGrants,
  type PermMatrix,
  type PolicyMode,
  type StagedGrants,
} from './grants';

const MATRIX_KEY = ['field-permissions'];
const NAV_KEY = ['me-nav'];
const EMPTY_MATRIX: PermMatrix = {};

export interface GrantEntry {
  fieldName: string;
  canEdit: boolean;
}

interface MatrixResponse {
  success: boolean;
  data: PermMatrix;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  return (json as { error?: string }).error || fallback;
}

/** Policy mode drives every default shown on this screen. */
export function usePolicyMode(): { mode: PolicyMode; isLoading: boolean } {
  const { data, isLoading } = useQuery<{ success: boolean; mode?: PolicyMode }>({
    queryKey: NAV_KEY,
    queryFn: async () => {
      const res = await fetch('/api/me/nav');
      if (!res.ok) throw new Error('Failed to load policy mode');
      return res.json();
    },
    staleTime: 60_000,
  });
  return { mode: data?.mode ?? 'legacy', isLoading };
}

export interface AccessGrants {
  /** Saved matrix with the admin's unsaved edits laid over it. */
  matrix: PermMatrix;
  isLoading: boolean;
  /** Save or copy in flight. */
  isSaving: boolean;
  error: string;
  clearError: () => void;
  /** Stage grants for one role+module locally. Nothing is sent until save(). */
  setGrants: (role: string, module: string, entries: GrantEntry[]) => void;
  /** Stage the legacy nav_access bridge row for a role+href (sent on save()). */
  setNavAccess: (role: string, navHref: string, hasAccess: boolean) => void;
  /** Number of staged field edits. */
  stagedCount: number;
  /** Send every staged edit. Edits that fail stay staged for a retry. */
  save: () => Promise<void>;
  /** Drop every staged edit. */
  discard: () => void;
  /** Clone every grant of `source` onto `target` (server-side transaction). */
  copyFromRole: (source: string, target: string) => Promise<void>;
}

async function postGrants(groupKey: string, group: StagedFlags): Promise<void> {
  const [role, module] = groupKey.split('::');
  const res = await fetch('/api/settings/field-permissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role,
      module,
      fields: Object.entries(group).map(([fieldName, canEdit]) => ({ fieldName, canEdit })),
    }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to save permission'));
}

async function postNavAccess(navKey: string, hasAccess: boolean): Promise<void> {
  const [role, module] = navKey.split('::');
  const res = await fetch('/api/settings/modules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, module, hasAccess }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to update sidebar access'));
}

/** Run every write; return the keys that succeeded and the first error message. */
async function settle(entries: [string, () => Promise<void>][]): Promise<{ ok: string[]; error: string }> {
  const results = await Promise.allSettled(entries.map(([, run]) => run()));
  const ok = entries.flatMap(([key], i) => (results[i].status === 'fulfilled' ? [key] : []));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  const error = failed ? (failed.reason instanceof Error ? failed.reason.message : 'Failed to save') : '';
  return { ok, error };
}

/**
 * The permission matrix plus every write path the Access Control screen needs.
 * Edits are staged locally (StagedGrants) and only sent on save(); discard()
 * drops them. A failed save keeps the failed edits staged and shows the error.
 */
export function useAccessGrants(): AccessGrants {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [staged, setStaged] = useState<StagedGrants>({});
  const [stagedNav, setStagedNav] = useState<StagedFlags>({});

  const { data, isLoading } = useQuery<MatrixResponse>({
    queryKey: MATRIX_KEY,
    queryFn: async () => {
      const res = await fetch('/api/settings/field-permissions');
      if (!res.ok) throw new Error(await readError(res, 'Failed to load permissions'));
      return res.json();
    },
  });
  const saved = data?.data ?? EMPTY_MATRIX;

  const setGrants = useCallback((role: string, module: string, entries: GrantEntry[]) => {
    setStaged((prev) => stageGrants(prev, `${role}::${module}`, entries, saved[role]?.[module] ?? {}));
  }, [saved]);

  const setNavAccess = useCallback((role: string, navHref: string, hasAccess: boolean) => {
    setStagedNav((prev) => ({ ...prev, [`${role}::${navHref}`]: hasAccess }));
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const grants = await settle(Object.entries(staged).map(([key, group]) => [key, () => postGrants(key, group)]));
      const nav = await settle(Object.entries(stagedNav).map(([key, value]) => [key, () => postNavAccess(key, value)]));
      // Refetch first so saved edits never flash back to their old value.
      await queryClient.invalidateQueries({ queryKey: MATRIX_KEY });
      const savedGroups = new Set(grants.ok);
      setStaged((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !savedGroups.has(k))));
      setStagedNav((prev) => withoutKeys(prev, nav.ok));
      setError(grants.error || nav.error);
    } finally {
      setSaving(false);
    }
  }, [staged, stagedNav, queryClient]);

  const discard = useCallback(() => {
    setStaged({});
    setStagedNav({});
    setError('');
  }, []);

  const copyFromRole = useCallback(async (source: string, target: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings/field-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: target, copyFrom: source }),
      });
      if (!res.ok) throw new Error(await readError(res, 'Failed to copy permissions'));
      setError('');
      await queryClient.invalidateQueries({ queryKey: MATRIX_KEY });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to copy permissions');
      throw err;
    } finally {
      setSaving(false);
    }
  }, [queryClient]);

  return {
    matrix: overlayGrants(saved, staged),
    isLoading,
    isSaving: saving,
    error,
    clearError: () => setError(''),
    setGrants,
    setNavAccess,
    stagedCount: countStagedGrants(staged),
    save,
    discard,
    copyFromRole,
  };
}
