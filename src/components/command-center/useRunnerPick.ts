'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

export interface PickupRunner {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
}

interface RunnersResponse {
  success: boolean;
  data?: PickupRunner[];
}

interface RunnerPickOptions {
  /** Breakdown handoffs narrow the roster to SRT-role users. */
  isBreakdown: boolean;
  defaultName?: string | null;
  defaultPhone?: string | null;
}

/** Roster identity of the picked CCR/SRT — null when the name is free-typed. */
interface PickedIdentity {
  /** Web users.id — sent so the server can scope the job to that person in the mobile webapp. */
  userId: number | null;
  /** Email — the stable pair↔mobile-user identity key written back onto the workshop pair. */
  email: string | null;
}

const NO_IDENTITY: PickedIdentity = { userId: null, email: null };

/** Case-insensitive, trim-tolerant roster lookup for the prefilled name. */
function findRunnerByName(runners: PickupRunner[], name: string): PickupRunner | null {
  const trimmedName = name.trim().toLowerCase();
  if (!trimmedName) return null;
  return runners.find((r) => r.name.trim().toLowerCase() === trimmedName) ?? null;
}

/**
 * Roster fetch + picked-runner state for the Send-to-CCR/SRT modal. Owns the
 * name/phone fields and the roster identity of the pick, and runs the one-shot
 * autofill once the roster resolves.
 */
export function useRunnerPick({ isBreakdown, defaultName, defaultPhone }: RunnerPickOptions) {
  const [runnerName, setRunnerName] = useState<string>(defaultName ?? '');
  const [runnerPhone, setRunnerPhone] = useState<string>(defaultPhone ?? '');
  const [picked, setPicked] = useState<PickedIdentity>(NO_IDENTITY);

  // Non-blocking roster fetch (mirrors SendToBreakdownRunnerModal): the
  // dropdown simply stays empty if the list cannot load.
  const { data: runnersData } = useQuery<RunnersResponse>({
    queryKey: ['pickup-runners', isBreakdown ? 'srt' : 'all'],
    queryFn: async () => {
      const res = await fetch(`/api/settings/pickup-runners${isBreakdown ? '?role=srt' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<RunnersResponse>;
    },
    staleTime: 60_000,
  });
  const runners = useMemo<PickupRunner[]>(
    () =>
      runnersData?.success && Array.isArray(runnersData.data) ? runnersData.data : [],
    [runnersData],
  );

  // One-shot autofill once the roster resolves (adjust-state-during-render,
  // React's documented prefill pattern — see breakdown/[id]/page.tsx): if the
  // prefilled runnerName matches a fetched runner (case-insensitive) and the
  // phone field is still empty, auto-fill the phone from that runner.
  const [autoFilled, setAutoFilled] = useState(false);
  if (!autoFilled && runners.length > 0) {
    setAutoFilled(true);
    const match = findRunnerByName(runners, runnerName);
    if (match) {
      setPicked({ userId: match.id, email: match.email ?? null });
      if (match.phone && !runnerPhone.trim()) setRunnerPhone(match.phone);
    }
  }

  /** Select-change handler: name + roster identity, phone from the roster if it has one. */
  const pickRunner = (name: string) => {
    setRunnerName(name);
    const match = runners.find((r) => r.name === name);
    setPicked({ userId: match?.id ?? null, email: match?.email ?? null });
    if (match?.phone) setRunnerPhone(match.phone);
  };

  return {
    runners,
    runnerName,
    runnerPhone,
    runnerUserId: picked.userId,
    runnerEmail: picked.email,
    pickRunner,
  };
}
