import { useMutation, useQueryClient } from '@tanstack/react-query';

/** Read the API's `{ error }` envelope off a failed response, with an HTTP fallback. */
async function errorOf(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(body.error ?? `Request failed (HTTP ${res.status})`);
}

/** PATCH profile, POST password reset, POST lockout clear for one user; all invalidate the users list. */
export function useUserMutations(userId: number, hooks: { onSaved: () => void; onReset: () => void }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['settings-users'] });

  const update = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch(`/api/settings/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw await errorOf(res);
      return res.json();
    },
    onSuccess: () => { void invalidate(); hooks.onSaved(); },
  });

  const resetPassword = useMutation({
    mutationFn: async ({ password, requireChange }: { password: string; requireChange: boolean }) => {
      const res = await fetch(`/api/settings/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, requireChange }),
      });
      if (!res.ok) throw await errorOf(res);
      return res.json();
    },
    onSuccess: () => { void invalidate(); hooks.onReset(); },
  });

  const unlock = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/settings/users/${userId}/unlock`, { method: 'POST' });
      if (!res.ok) throw await errorOf(res);
      return res.json();
    },
    onSuccess: () => { void invalidate(); },
  });

  return { update, resetPassword, unlock };
}
