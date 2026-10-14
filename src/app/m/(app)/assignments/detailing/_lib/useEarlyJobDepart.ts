'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { MobileApiError } from '@/lib/mobile/client';
import { departOrQueue, departQueueId } from '@/lib/offline/jobDepart';
import { sgMinutesOfDay } from '@/lib/sgTime';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { ACTIVE_KEY } from './loadDetailingCard';
import { useQueuedDepart } from './useQueuedDepart';
import type { ClaimEligibilityState } from './claimEligibility';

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

type Overlay = Partial<EarlyJobView> | null;

/** Re-read the Early Job view (claim eligibility + the active job cards). */
function refreshEarlyJob(qc: QueryClient, assignmentId: string): void {
  void qc.invalidateQueries({ queryKey: ['mobile-claim-eligibility', assignmentId] });
  void qc.invalidateQueries({ queryKey: ACTIVE_KEY });
}

/** False once the component has unmounted (async work must not set state then). */
function useMountedRef(): RefObject<boolean> {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return mounted;
}

/** True from the first render where `on` held, for the rest of this page load. */
function useSticky(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  // Derived state, set during render.
  if (on && !held) setHeld(true);
  return on || held;
}

/**
 * This tap's overlay on the server view: reset on a different visit, and
 * settled by the offline queue (drained → re-read the server view once;
 * set aside → "Depart not recorded").
 */
function useDepartTap(qc: QueryClient, assignmentId: string, visitKey: string | undefined) {
  const [local, setLocal] = useState<Overlay>(null);
  const [queuedTap, setQueuedTap] = useState(false);
  const [error, setError] = useState('');
  const [refreshes, setRefreshes] = useState(0);
  const [tapKey, setTapKey] = useState(visitKey);
  // A different visit: this tap's overlay belongs to the previous one.
  if (tapKey !== visitKey) {
    setTapKey(visitKey);
    setLocal(null);
    setQueuedTap(false);
    setError('');
  }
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
    refreshEarlyJob(qc, assignmentId);
  }, [refreshes, qc, assignmentId]);
  return { local, setLocal, queuedTap, setQueuedTap, error, setError };
}

type DepartTap = ReturnType<typeof useDepartTap>;

/** The server wins once it has a Depart; until then this tap shows. */
function mergeView(view: EarlyJobView | null, local: Overlay): EarlyJobView | null {
  return view && local && !view.departedAt ? { ...view, ...local } : view;
}

function isDepartOpen(merged: EarlyJobView | null, at: Date): boolean {
  if (!merged) return false;
  return sgMinutesOfDay(at) >= minutesOf(merged.opensAt);
}

interface SendCtx {
  qc: QueryClient;
  assignmentId: string;
  visitKey?: string;
  tap: DepartTap;
  mounted: RefObject<boolean>;
  setDeparting: (on: boolean) => void;
}

/** One Depart: sent (server verdict) or queued offline with its tap time. */
async function sendDepart({ qc, assignmentId, visitKey, tap, mounted, setDeparting }: SendCtx): Promise<void> {
  setDeparting(true);
  tap.setError('');
  try {
    const outcome = await departOrQueue(assignmentId, visitKey ? { visitKey } : {});
    if (!mounted.current) return;
    if (outcome.status === 'queued') {
      tap.setLocal({ departedAt: outcome.tappedAt });
      tap.setQueuedTap(true);
      return;
    }
    tap.setLocal({ departedAt: outcome.data.departedAt, state: outcome.data.state, capReached: outcome.data.capReached });
    refreshEarlyJob(qc, assignmentId);
  } catch (err) {
    if (!mounted.current) return;
    tap.setError(err instanceof MobileApiError ? err.message : 'Depart not saved — try again');
  } finally {
    if (mounted.current) setDeparting(false);
  }
}

/** Depart button state for the detailing form (D4, R2). The server clock
 *  decides ON_TIME / LATE; this only shows the tap until the server answers. */
export function useEarlyJobDepart({ assignmentId, visitKey, view, awaitingServer = false, now = systemNow }: Args): EarlyJobDepart {
  const qc = useQueryClient();
  const [departing, setDeparting] = useState(false);
  const mounted = useMountedRef();
  const tap = useDepartTap(qc, assignmentId, visitKey);
  const merged = mergeView(view, tap.local);
  const departOpen = isDepartOpen(merged, now());
  const holdsStart = merged?.state === 'SCHEDULED' && !merged.departedAt;
  // Sticky for this page load: Start stays a manual tap after Depart.
  const manualStart = useSticky(holdsStart);
  const departed = Boolean(merged?.departedAt);
  useTick(Boolean(merged) && !departed && !departOpen);
  const startPending = useCappedWait(awaitingServer);
  const canSend = Boolean(merged) && !departed && departOpen && !departing;

  return {
    view: merged,
    departOpen,
    departing,
    blocksStart: departing,
    queued: tap.queuedTap && !view?.departedAt,
    error: tap.error,
    depart: () => {
      if (canSend) void sendDepart({ qc, assignmentId, visitKey, tap, mounted, setDeparting });
    },
    startPending,
    holdsStart,
    manualStart,
  };
}

interface VisitDepartArgs {
  assignmentId: string;
  /** The caller's current visit pair seq (the Depart / Start queue key). */
  visitSeq: number | null | undefined;
  isRecoveryLane: boolean;
  reviewMode: boolean;
  notStarted: boolean;
  eligibility: Pick<ClaimEligibilityState, 'earlyJob' | 'status'>;
}

/** Depart (Early Job $25) on the detailing form — never on the recovery lane (SRT) or in review. */
export function useVisitDepart({ assignmentId, visitSeq, isRecoveryLane, reviewMode, notStarted, eligibility }: VisitDepartArgs): EarlyJobDepart {
  const departLane = !isRecoveryLane && !reviewMode;
  return useEarlyJobDepart({
    assignmentId,
    visitKey: visitSeq == null ? undefined : String(visitSeq),
    view: departLane ? eligibility.earlyJob ?? null : null,
    awaitingServer: departLane && notStarted && eligibility.status === 'loading',
  });
}
