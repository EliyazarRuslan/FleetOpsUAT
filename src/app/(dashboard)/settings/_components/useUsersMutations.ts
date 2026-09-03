'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

interface UsersMutationCallbacks {
  /** Fired after a successful create (UsersSection closes the add form). */
  onCreated: () => void;
  /** Fired after a successful password reset (UsersSection flips the "done" state). */
  onPasswordReset: () => void;
}

/** Create / update / reset-password mutations for the Users section. Each one
 *  invalidates the shared `settings-users` query so every consumer refreshes. */
export function useUsersMutations({ onCreated, onPasswordReset }: UsersMutationCallbacks) {
  const queryClient = useQueryClient();

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings-users'] }); onCreated(); },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/settings/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-users'] }),
  });

  const resetPassword = useMutation({
    mutationFn: async ({ id, password, requireChange }: { id: number; password: string; requireChange: boolean }) => {
      const res = await fetch(`/api/settings/users/${id}/reset-password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, requireChange }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { onPasswordReset(); queryClient.invalidateQueries({ queryKey: ['settings-users'] }); },
  });

  return { createUser, updateUser, resetPassword };
}

export type UsersMutations = ReturnType<typeof useUsersMutations>;
