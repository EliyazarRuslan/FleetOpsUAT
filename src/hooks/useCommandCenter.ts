'use client';

import { useQuery } from '@tanstack/react-query';
import type { CommandCenterData } from '@/types/command-center';

interface CommandCenterResponse {
  success: boolean;
  data: CommandCenterData;
  error?: string;
}

const POLL_INTERVAL = 15_000; // 15 seconds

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
  });
}
