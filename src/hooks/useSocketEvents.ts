'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { toast } from '@/components/ui/Toast';
import { markFresh } from '@/hooks/useFreshJobs';
import { setSocketStatus } from '@/hooks/useSocketStatus';
import { MY_APPROVALS_KEY } from '@/app/(dashboard)/my-approvals/_lib/query-keys';
import { readyReturnToast } from '@/lib/vendorPortal/readyReturnToast';
import { backToBackCreatedToast } from '@/lib/backToBack/office';

interface DetailingAddedPayload {
  id: string;
  vehicleNumber: string | null;
  timeSlot: string;
  effectiveSlot: string;
  movedToWaitlist: boolean;
  addedBy: string;
  addedById: number;
  date: string;
}

/**
 * The Management Dashboard listens to six busy events; one trailing-edge timer
 * collapses a burst (a CCE filing ten jobs, a roster regenerate) into a single
 * refetch of the `['management-dashboard']` prefix.
 */
const DASH_INVALIDATE_DEBOUNCE_MS = 2_000;
let dashTimer: ReturnType<typeof setTimeout> | null = null;
function invalidateDashboard(queryClient: ReturnType<typeof useQueryClient>): void {
  if (dashTimer) clearTimeout(dashTimer);
  dashTimer = setTimeout(() => {
    dashTimer = null;
    queryClient.invalidateQueries({ queryKey: ['management-dashboard'] });
  }, DASH_INVALIDATE_DEBOUNCE_MS);
}

const SLOT_LABEL: Record<string, string> = {
  '0930': '0930 - 1000',
  '1130': '1130 - 1200',
  '1330': '1330 - 1400',
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping Vehicle',
  RETURNS: 'Open / Close Rental',
  TEST_DRIVE: 'Test Drive / Self Drive',
  WAITLIST: 'Wait List',
  BREAKDOWN: 'Breakdown',
};

let socket: Socket | null = null;

function getSocketUrl(): string {
  if (process.env.NEXT_PUBLIC_SOCKET_URL) {
    return process.env.NEXT_PUBLIC_SOCKET_URL;
  }
  const port = process.env.NEXT_PUBLIC_SOCKET_PORT || '3002';
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:${port}`;
  }
  return '';
}

function getSocket(): Socket {
  if (!socket) {
    socket = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
  }
  return socket;
}

/**
 * Connect to Socket.io and invalidate React Query caches on events.
 * Use in the dashboard layout so all pages benefit.
 */
export function useSocketEvents() {
  const queryClient = useQueryClient();
  const { data: meData } = useQuery<{
    success: boolean;
    data?: { id?: number; email?: string; roles?: string[] };
    user?: { id?: number; email?: string };
  }>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const selfId = meData?.data?.id ?? meData?.user?.id;
  // Joined to a stable string so the effect only re-subscribes when roles change.
  const rolesKey = (meData?.data?.roles ?? []).join(',');

  useEffect(() => {
    const s = getSocket();
    const onConnect = () => setSocketStatus('connected');
    const onDrop = (reason?: unknown) => {
      setSocketStatus(navigator.onLine === false ? 'offline' : 'reconnecting');
      // The server closed the socket on purpose; socket.io will not retry by itself.
      if (reason === 'io server disconnect') s.connect();
    };
    const onOffline = () => setSocketStatus('offline');
    s.on('connect', onConnect);
    s.on('disconnect', onDrop);
    s.on('connect_error', onDrop);
    window.addEventListener('offline', onOffline);
    setSocketStatus(s.connected ? 'connected' : 'reconnecting');

    s.on('breakdown:new', (payload: { id?: string }) => {
      invalidateDashboard(queryClient);
      if (payload?.id) markFresh('breakdown', payload.id, 'breakdown');
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
    });

    s.on('breakdown:updated', () => {
      invalidateDashboard(queryClient);
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    });

    s.on('status:changed', () => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['availability'] });
    });

    s.on('job:created', () => {
      invalidateDashboard(queryClient);
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
    });

    s.on('job:updated', () => {
      invalidateDashboard(queryClient);
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
      // Mobile recovery actions (accept / assign / return / pend) mirror onto
      // the planner job — refresh its card, detail editor and Journey timeline.
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['detailing-job'] });
      queryClient.invalidateQueries({ queryKey: ['job-journey'] });
      // Command Center → Early jobs (tag, Depart, Traffic's changes).
      queryClient.invalidateQueries({ queryKey: ['early-jobs'] });
      // Open quotation review drawers (vendor amend / ready-return lands as job:updated).
      queryClient.invalidateQueries({ queryKey: ['quotation-context'] });
      // Back-To-Back chip + job panels (undo / close push job:updated).
      queryClient.invalidateQueries({ queryKey: ['back-to-back'] });
    });

    s.on('workshop:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    });

    // Vendor marked a workshop job Ready to Return: refresh the lanes and tell
    // Traffic where to collect it (job:updated also fires for the planner row).
    s.on('workshop:ready-return', (payload: unknown) => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      const t = readyReturnToast(payload, rolesKey ? rolesKey.split(',') : []);
      if (t) toast(t.message, 'info', 8000, t.action);
    });

    // Back-To-Back confirmed on a phone: R returned, B collected instead of
    // replacement A. Refresh the board, the Needs-you chip and job panels, and
    // tell the office A needs rescheduling.
    s.on('backToBack:created', (payload: unknown) => {
      queryClient.invalidateQueries({ queryKey: ['back-to-back'] });
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
      const t = backToBackCreatedToast(payload);
      if (t) toast(t.message, 'warning', 10000, t.action);
    });

    s.on('fleet:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    });

    s.on('detailing:added', (payload: DetailingAddedPayload) => {
      invalidateDashboard(queryClient);
      if (payload?.id) {
        const tone = payload.effectiveSlot === 'WAITLIST' ? 'waitlist' : 'slot';
        markFresh('detailing', payload.id, tone);
      }
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });

      // Skip echo for the user who triggered it
      if (selfId && payload.addedById === selfId) return;

      const vehicle = payload.vehicleNumber || 'New job';
      const slotLabel = SLOT_LABEL[payload.effectiveSlot] || payload.effectiveSlot;
      const waitlistSuffix = payload.movedToWaitlist ? ' (slot full — moved to Wait List)' : '';
      toast.info(
        `${payload.addedBy} added ${vehicle} → ${slotLabel}${waitlistSuffix}`,
        4000,
      );
    });

    s.on('runner:update', (payload: { jobId: string; token: string; status: string; createdAt: string }) => {
      queryClient.invalidateQueries({ queryKey: ['runner-tokens', payload.jobId] });
      queryClient.invalidateQueries({ queryKey: ['runner-tokens'] }); // broader match
      queryClient.invalidateQueries({ queryKey: ['detailing'] });     // runner_status reflected in main list
    });

    // Workflow inbox events (NOTIF-01/02/03) — the 30s poll on My Approvals
    // remains the fallback; these make the inbox update live. The refetch
    // itself hits listPendingForUser, which enforces canActOnInstance
    // server-side, so no domain data needs to ride the socket payload.
    s.on('workflow:pending', () => {
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
      queryClient.invalidateQueries({ queryKey: ['quotation-context'] });
    });

    s.on('workflow:reassigned', () => {
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
      queryClient.invalidateQueries({ queryKey: ['quotation-context'] });
    });

    s.on('workflow:escalated', () => {
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
      queryClient.invalidateQueries({ queryKey: ['quotation-context'] });
    });

    // Earnings Ledger — adjustments, deductions, incentive-row saves and
    // Breakdown Roster writes for a month. Keys are keyed by mobileUserId,
    // the payload by email, so refresh every open time record + day receipt.
    s.on('timesheet:updated', () => {
      invalidateDashboard(queryClient);
      queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
    });

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDrop);
      s.off('connect_error', onDrop);
      window.removeEventListener('offline', onOffline);
      s.off('breakdown:new');
      s.off('breakdown:updated');
      s.off('status:changed');
      s.off('job:created');
      s.off('job:updated');
      s.off('workshop:updated');
      s.off('workshop:ready-return');
      s.off('backToBack:created');
      s.off('fleet:updated');
      s.off('detailing:added');
      s.off('runner:update');
      s.off('workflow:pending');
      s.off('workflow:reassigned');
      s.off('workflow:escalated');
      s.off('timesheet:updated');
    };
  }, [queryClient, selfId, rolesKey]);
}
