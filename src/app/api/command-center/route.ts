import { NextRequest, NextResponse } from 'next/server';
import { todaySg, sgDayRange } from '@/lib/sgTime';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { db } from '@/server/db';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';
import type {
  CommandCenterData,
  HeroMetric,
  DispatchItem,
  BreakdownItem,
  ReplacementPoolItem,
  ExceptionQueueItem,
  LiveFeedEvent,
} from '@/types/command-center';

/**
 * HOT PATH — Command Center dashboard data.
 * This endpoint is polled every 60s as a fallback and invalidated
 * in real-time via Socket.io events. Monitor latency closely;
 * all queries run in parallel via Promise.all.
 *
 * Responses are cached in-process for 30s (same pattern as
 * /api/workshop/summary). The payload is not user-specific — all
 * authenticated users see the same dashboard data — so a single
 * module-level cache is safe.
 */

type CommandCenterPayload = Awaited<ReturnType<typeof loadData>>;

let cache: { payload: CommandCenterPayload; at: number } | null = null;
const CACHE_MS = 30_000;

async function loadData() {
    const now = new Date();
    // "Today" is the Singapore calendar day; on a UTC host the server's own
    // midnight is 08:00 SGT and would drop the morning's jobs.
    const { start: todayStart, end: todayEnd } = sgDayRange(todaySg(now));

    // Run all queries in parallel.
    // NOTE: jobCounts and openBreakdowns are derived from todaysJobs.length
    // and breakdownCases.length respectively — no separate count queries needed.
    const [
      replacementCounts,
      , // pending QC count — queried for future card, not consumed yet
      todaysJobs,
      breakdownCases,
      exceptionGroups,
      recentEvents,
      fleetDisposition,
      servicingRecords,
    ] = await Promise.all([
      // Replacement pool counts by status
      db.replacementAssignment.groupBy({
        by: ['status'],
        _count: { id: true },
      }),

      // Hero: pending QC — jobs with status PENDING_QC
      db.job.count({
        where: { status: 'PENDING_QC' },
      }),

      // Dispatch pulse: today's jobs with vehicle info (also used for jobCounts hero)
      db.job.findMany({
        where: {
          scheduledStartAt: { gte: todayStart, lt: todayEnd },
        },
        orderBy: { scheduledStartAt: 'asc' },
        take: 50,
        include: {
          sourceVehicle: { select: { vehicleNumber: true } },
          replacementVehicle: { select: { vehicleNumber: true } },
        },
      }),

      // Breakdown desk: open cases with vehicle (also used for openBreakdowns hero
      // AND for deriving pendingCceCases below — cceOwner is selected for that use)
      db.breakdownCase.findMany({
        where: { status: 'OPEN' },
        orderBy: { reportedAt: 'desc' },
        take: 50,
        include: {
          vehicle: { select: { vehicleNumber: true, cceOwner: true } },
        },
      }),

      // Exception queue: group open exceptions by type
      db.exceptionItem.groupBy({
        by: ['exceptionType'],
        where: { status: 'OPEN' },
        _count: { id: true },
      }),

      // Live feed: recent vehicle events
      db.vehicleEvent.findMany({
        orderBy: { occurredAt: 'desc' },
        take: 10,
        include: {
          vehicle: { select: { vehicleNumber: true } },
        },
      }),

      // Fleet disposition: count vehicles by current status
      db.vehicleStatus.groupBy({
        by: ['code'],
        where: { isCurrent: true },
        _count: { id: true },
      }),

      // Servicing: vehicles with upcoming/overdue service
      db.vehicleServicing.findMany({
        where: { nextServiceDate: { not: null } },
        select: { nextServiceDate: true },
      }),
    ]);

    // Pending CCE: derived from the already-fetched OPEN breakdownCases (same
    // where + orderBy as before), top 10 — avoids a duplicate findMany round-trip.
    const pendingCceCases = breakdownCases.slice(0, 10);

    // Derive counts from the already-fetched lists (avoids 2 extra DB round-trips)
    const jobCounts = todaysJobs.length;
    const openBreakdowns = breakdownCases.length;

    // Build replacement pool summary from fleet disposition
    const dispositionMap: Record<string, number> = Object.fromEntries(
      fleetDisposition.map((d) => [d.code, d._count.id]),
    );
    const availableCount = dispositionMap['AVAILABLE'] ?? 0;
    const replacementOutCount = dispositionMap['REPLACEMENT_OUT'] ?? 0;
    const workshopCount = dispositionMap['WORKSHOP'] ?? 0;
    const pendingCloseCount = dispositionMap['PENDING_CLOSE'] ?? 0;

    // Also keep assignment-level counts for backward compat
    const replacementMap: Record<string, number> = Object.fromEntries(
      replacementCounts.map((r) => [r.status, r._count.id]),
    );
    const plannedReplacements = replacementMap['PLANNED'] ?? 0;

    // Compute servicing alert counts
    const servicingNow = new Date();
    let servicingOverdue = 0;
    let servicingDue = 0;
    for (const s of servicingRecords) {
      if (s.nextServiceDate) {
        const alert = computeServicingAlertLevel(s.nextServiceDate, servicingNow);
        if (alert.level === 'OVERDUE') servicingOverdue++;
        else if (alert.level === 'SERVICING_DUE') servicingDue++;
      }
    }

    // Count unslotted jobs (no scheduled time)
    const unslottedCount = todaysJobs.filter((j) => !j.scheduledStartAt).length;

    // Count breakdowns requiring tow
    const towCount = breakdownCases.filter((b) => b.towRequired).length;

    const heroMetrics: HeroMetric[] = [
      {
        label: 'Jobs Planned',
        value: jobCounts,
        detail: unslottedCount > 0 ? `${unslottedCount} unslotted` : 'All slotted',
        tone: 'neutral',
      },
      {
        label: 'Replacement Ready',
        value: availableCount || plannedReplacements,
        detail: replacementOutCount > 0 ? `${replacementOutCount} currently out` : 'None out',
        tone: 'ready',
      },
      {
        label: 'Open Breakdowns',
        value: openBreakdowns,
        detail: towCount > 0 ? `${towCount} towing required` : 'No towing needed',
        tone: openBreakdowns > 0 ? 'critical' : 'neutral',
      },
      {
        label: 'Servicing Overdue',
        value: servicingOverdue,
        detail: servicingDue > 0 ? `${servicingDue} more due soon` : 'Fleet servicing on track',
        tone: servicingOverdue > 5 ? 'critical' : servicingOverdue > 0 ? 'warning' : 'neutral',
      },
    ];

    const dispatchPulse: DispatchItem[] = todaysJobs.map((j) => ({
      jobId: j.id,
      window: j.scheduledStartAt
        ? j.scheduledStartAt.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false })
        : 'TBD',
      job: j.title,
      vehicle: j.sourceVehicle?.vehicleNumber ?? j.replacementVehicle?.vehicleNumber ?? '-',
      customer: j.branchCode ?? '-',
      owner: j.coordinatorName ?? 'Unassigned',
      status: j.status,
    }));

    const breakdownDesk: BreakdownItem[] = breakdownCases.map((b) => ({
      id: b.id,
      vehicle: b.vehicle.vehicleNumber,
      issue: b.summary,
      severity: b.severity,
      action: b.towRequired ? 'Tow + replacement' : 'Runner dispatch',
      eta: '-',
    }));

    const replacementPool: ReplacementPoolItem[] = [
      { label: 'Available now', count: availableCount || plannedReplacements, note: 'Ready for dispatch' },
      { label: 'Replacement out', count: replacementOutCount, note: 'Currently with customers' },
      { label: 'Workshop', count: workshopCount, note: 'Not dispatchable' },
      { label: 'Pending close', count: pendingCloseCount, note: 'Awaiting rental closure' },
    ];

    const exceptionQueue: ExceptionQueueItem[] = exceptionGroups.map((g) => ({
      id: g.exceptionType,
      title: formatExceptionType(g.exceptionType),
      count: g._count.id,
      description: `${g._count.id} open ${g.exceptionType.toLowerCase().replace(/_/g, ' ')} items`,
    }));

    const liveFeed: LiveFeedEvent[] = recentEvents.map((e) => ({
      id: e.id,
      timestamp: e.occurredAt.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false }),
      summary: `${e.vehicle.vehicleNumber} ${e.eventSummary}`,
    }));

    // Pending CCE items
    const pendingCce = pendingCceCases.map((c) => ({
      id: c.id,
      type: 'breakdown' as const,
      vehicleNumber: c.vehicle.vehicleNumber,
      cceOwner: c.vehicle.cceOwner,
      summary: c.summary,
      severity: c.severity,
    }));

    const data: CommandCenterData & { pendingCce: typeof pendingCce } = {
      heroMetrics,
      dispatchPulse,
      breakdownDesk,
      replacementPool,
      exceptionQueue,
      liveFeed,
      pendingCce,
      refreshedAt: now.toISOString(),
    };

    return data;
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    // 30s in-process cache — payload is shared across all users. Avoids
    // re-running the parallel query band on every poll. Socket events
    // handle real-time invalidation on the client.
    let payload: CommandCenterPayload;
    if (cache && Date.now() - cache.at < CACHE_MS) {
      payload = cache.payload;
    } else {
      payload = await loadData();
      cache = { payload, at: Date.now() };
    }

    // Cache for 5s at the HTTP layer too — prevents duplicate hits on
    // browser refresh.
    return NextResponse.json(
      { success: true, data: payload },
      { headers: { 'Cache-Control': 'private, max-age=5' } },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load command center data' },
      { status: 500 },
    );
  }
}

function formatExceptionType(type: string): string {
  return type
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}
