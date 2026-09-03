'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface CceUserRow {
  id: number;
  fullName: string;
  cce: string | null;
  email: string | null;
  mobile: string | null;
  workPhone: string | null;
  active: number;
}

export interface CceForm {
  fullName: string;
  cce: string;
  email: string;
  mobile: string;
  workPhone: string;
}

export const EMPTY_CCE_FORM: CceForm = { fullName: '', cce: '', email: '', mobile: '', workPhone: '' };

export interface CceUsersResponse {
  success: boolean;
  data: CceUserRow[];
  error?: string;
}

/** Roster query for the CCE section. */
export function useCceUsersQuery() {
  return useQuery<CceUsersResponse>({
    queryKey: ['cce-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/cce-users');
      if (!res.ok) throw new Error('Failed to load CCE users');
      return res.json();
    },
  });
}

interface CceMutationCallbacks {
  onCreated: () => void;
  onUpdated: () => void;
  onRemoved: () => void;
}

/** Create / update / remove mutations; each invalidates `cce-users` then
 *  hands control back to the section so it can close the relevant UI. */
export function useCceUsersMutations({ onCreated, onUpdated, onRemoved }: CceMutationCallbacks) {
  const queryClient = useQueryClient();

  const createUser = useMutation({
    mutationFn: async (form: CceForm) => {
      const res = await fetch('/api/settings/cce-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      onCreated();
    },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, form }: { id: number; form: CceForm }) => {
      const res = await fetch(`/api/settings/cce-users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      onUpdated();
    },
  });

  const removeUser = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/cce-users/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      onRemoved();
    },
  });

  return { createUser, updateUser, removeUser };
}

export type CceUsersMutations = ReturnType<typeof useCceUsersMutations>;
