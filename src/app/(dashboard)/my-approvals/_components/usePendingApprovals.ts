'use client';

import { useQuery } from '@tanstack/react-query';
import type { PendingItem } from './ApprovalQueueCard';
import { MY_APPROVALS_KEY } from '../_lib/query-keys';

interface MyApprovalsResponse {
  success: boolean;
  data?: PendingItem[];
  error?: string;
}

async function fetchMyApprovals(): Promise<MyApprovalsResponse> {
  const res = await fetch('/api/workflow/my-approvals');
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error((j as { error?: string }).error || 'Failed to load approvals');
  }
  const json = (await res.json()) as MyApprovalsResponse;
  if (!json.success) throw new Error(json.error || 'Failed to load approvals');
  return json;
}

/** The pending inbox, polled every 30 s. */
export function usePendingApprovals() {
  return useQuery<MyApprovalsResponse>({
    queryKey: MY_APPROVALS_KEY,
    queryFn: fetchMyApprovals,
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });
}

export type PendingApprovalsQuery = ReturnType<typeof usePendingApprovals>;
