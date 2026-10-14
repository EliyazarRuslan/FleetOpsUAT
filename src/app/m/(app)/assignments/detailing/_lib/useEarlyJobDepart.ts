'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MobileApiError } from '@/lib/mobile/client';
import { departOrQueue, departQueueId } from '@/lib/offline/jobDepart';
import { sgMinutesOfDay } from '@/lib/sgTime';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { ACTIVE_KEY } from './loadDetailingCard';
import { useQueuedDepart } from './useQueuedDepart';

export interface EarlyJobDepart {
  /** Server view, overlaid with this tap until the server has a Depart. */
  view: EarlyJobView | null;
  /** SGT clock is past the Depart opening time (07:00). The server re-checks the day. */
  departOpen: boolean;
  departing: boolean;
  /** A live Depart is in flight — Start must wait for it. */
  blocksStart: boolean;
  /** The tap is parked offline and the server has not confirmed it yet. */
  queued: boolean;
  error: string;
  depart: () => void;
  /** Still waiting (≤ 3 s) for the server's first answer — auto-start must not decide yet. */
  startPending: boolean;
  /** An undeparted scheduled Early Job — the form must not auto-open Start. */
  holdsStart: boolean;
  /** Start has been held on this page — it stays a manual tap after Depart. */
  manualStart: boolean;
}

interface Args {
  assignmentId: string;
  visitKey?: string;
  view: EarlyJobView | null;
  /** The server's first eligibility answer is still loading (online). The
   *  cached card may be stale, so auto-start waits for it — capped at 3 s. */
  awaitingServer?: boolean;
  /** Injectable clock (tests). */
  now?: () => Date;
}

const TICK_MS = 30_000;
/** Longest auto-start waits for the server's first answer before trusting the cached card. */
export const SERVER_WAIT_MS = 3_000;
const systemNow = (): Date => new Date();

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Re-render on a slow tick while `active`, so Depart opens at 07:00 without a reload. */
function useTick(active: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), TICK_MS);
    return () => clearInterval(id);
  }, [active]);
}

/** True while `pending` and fewer than SERVER_WAIT_MS have passed since it began. */
function useCappedWait(pending: boolean): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!pending) return undefined;
    const id = setTimeout(() => setExpired(true), SERVER_WAIT_MS);
    return () => clearTimeout(id);
  }, [pending]);
  return pending && !expired;
}

/** Depart button state for the detailing form (D4, R2). The server clock
 *  decides ON_TIME / LATE; this only shows the tap until the server answers. */
export function useEarlyJobDepart({ assignmentId, visitKey, view, awaitingServer = false, now = systemNow }: Args): EarlyJobDepart {
  const qc = useQueryClient();
  const [local, setLocal] = useState<Partial<EarlyJobView> | null>(null);
  const [departing, setDeparting] = useState(false);
  const [queuedTap, setQueuedTap] = useState(false);
  const [error, setError] = useState('');
  const [held, setHeld] = useState(false);
  const [refreshes, setRefreshes] = useState(0);
  const [tapKey, setTapKey] = useState(visitKey);
  // A different visit: this tap's overlay belongs to the previous one.
  if (tapKey !== visitKey) {
    setTapKey(visitKey);
    setLocal(null);
    setQueuedTap(false);
    setError('');
  }
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const queueState = useQueuedDepart(departQueueId(assignmentId, visitKey), queuedTap);
  // Derived state, settled during render: the parked tap left the queue.
  if (queueState === 'drained') {
    setQueuedTap(false);
    setRefreshes((n) => n + 1);
  } else if (queueState === 'set-aside') {
    setQueuedTap(false);
    setLocal(null);
    setError('Depart not recorded — tell Traffic');
  }
  // After a replay, re-read the server view once so the verdict replaces "will sync".
  useEffect(() => {
    if (refreshes === 0) return;
    void qc.invalidateQueries({ queryKey: ['mobile-claim-eligibility', assignmentId] });
    void qc.invalidateQueries({ queryKey: ACTIVE_KEY });
  }, [refreshes, qc, assignmentId]);
  // The server wins once it has a Depart; until then this tap shows.
  const merged = view && local && !view.departedAt ? { ...view, ...local } : view;
  const departOpen = Boolean(merged) && sgMinutesOfDay(now()) >= minutesOf(merged?.opensAt ?? '00:00');
  const holdsStart = merged?.state === 'SCHEDULED' && !merged.departedAt;
  // Sticky for this page load (derived state, set during render).
  if (holdsStart && !held) setHeld(true);
  useTick(Boolean(merged) && !merged?.departedAt && !departOpen);
  const startPending = useCappedWait(awaitingServer);

  async function run(): Promise<void> {
    if (departing || !merged || merged.departedAt || !departOpen) return;
    setDeparting(true);
    setError('');
    try {
      const outcome = await departOrQueue(assignmentId, visitKey ? { visitKey } : {});
      if (!mounted.current) return;
      if (outcome.status === 'queued') {
        setLocal({ departedAt: outcome.tappedAt });
        setQueuedTap(true);
        return;
      }
      setLocal({ departedAt: outcome.data.departedAt, state: outcome.data.state, capReached: outcome.data.capReached });
      void qc.invalidateQueries({ queryKey: ['mobile-claim-eligibility', assignmentId] });
      void qc.invalidateQueries({ queryKey: ACTIVE_KEY });
    } catch (err) {
      if (!mounted.current) return;
      setError(err instanceof MobileApiError ? err.message : 'Depart not saved — try again');
    } finally {
      if (mounted.current) setDeparting(false);
    }
  }

  return {
    view: merged,
    departOpen,
    departing,
    blocksStart: departing,
    queued: queuedTap && !view?.departedAt,
    error,
    depart: () => void run(),
    startPending,
    holdsStart,
    manualStart: holdsStart || held,
  };
}
