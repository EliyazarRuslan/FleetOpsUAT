'use client';

import { useQuery } from '@tanstack/react-query';
import type { CommandCenterData } from '@/types/command-center';

interface CommandCenterResponse {
  success: boolean;
  data: CommandCenterData;
  error?: string;
}

// Polling is a fallback only — Socket.io events are the primary
// real-time update mechanism (see useSocketEvents).
const POLL_INTERVAL = 60_000; // 1 minute fallback
const STALE_TIME = 10_000; // 10 seconds

async function fetchCommandCenter(): Promise<CommandCenterData> {
  const res = await fetch('/api/command-center');
  if (!res.ok) {
    throw new Error(`Command center fetch failed: ${res.status}`);
  }
  const json: CommandCenterResponse = await res.json();
  if (!json.success) {
    throw new Error(json.error ?? 'Unknown error');
  }
  return json.data;
}

export function useCommandCenter() {
  return useQuery<CommandCenterData>({
    queryKey: ['command-center'],
    queryFn: fetchCommandCenter,
    refetchInterval: POLL_INTERVAL,
    refetchIntervalInBackground: false,
    staleTime: STALE_TIME,
  });
}
