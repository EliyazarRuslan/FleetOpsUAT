'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { MY_APPROVALS_KEY } from '../_lib/query-keys';

async function postDecision(url: string, body: Record<string, string>, fallback: string) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error((j as { error?: string } | null)?.error || fallback);
  }
  const json = await res.json();
  if (!json?.success) throw new Error(json?.error || fallback);
  return json;
}

/**
 * Approve / reject mutations for one workflow instance. On success each
 * toasts and invalidates the my-approvals query so the item drops out.
 */
export function useApprovalDecision(instanceId: number, onRejected: () => void) {
  const queryClient = useQueryClient();
  const base = `/api/workflow/instances/${instanceId}`;

  const approve = useMutation({
    mutationFn: (comment: string) => {
      const trimmed = comment.trim();
      return postDecision(`${base}/approve`, trimmed ? { comment: trimmed } : {}, 'Failed to approve');
    },
    onSuccess: () => {
      toast.success('Approved');
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    },
  });

  const reject = useMutation({
    mutationFn: (reason: string) => postDecision(`${base}/reject`, { reason }, 'Failed to reject'),
    onSuccess: () => {
      toast.success('Rejected');
      onRejected();
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to reject');
    },
  });

  return { approve, reject, busy: approve.isPending || reject.isPending };
}
