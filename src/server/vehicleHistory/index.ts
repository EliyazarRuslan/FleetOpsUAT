// Vehicle History — the orchestrator.
//
// Runs every requested source over a widening window and merges the results
// into one newest-first timeline. Federation is the whole design: nothing is
// stored, so a page is only ever as fresh (and as slow) as the tables behind
// it.
//
// Partial failure is a first-class outcome. A source that throws — a table
// missing on a half-migrated environment, a query timing out — logs and
// contributes nothing; it never takes the timeline down with it. A vehicle's
// accident record is still worth showing when its wash log is unreachable.
import type {
  TimeRange, VehicleEventType, VehicleHistoryPage, VehicleHistorySource,
  VehicleHistorySummary, VehicleRef, VehicleTimelineEvent,
} from './types';
import { VEHICLE_EVENT_TYPES } from './types';
import { MIN_PAGE_EVENTS, emptyCounts, sliceSchedule, sortAndDedupe, withinRange } from './merge';
import { sourcesFor } from './sources';
import { resolveVehicle } from './vehicle';
import { vehicleAccidentSummary } from '@/server/accidents/vehicleSummary';

/** No FleetOps record predates this; it is the floor when no `since` is given. */
const EPOCH = new Date(0);

export interface VehicleHistoryQuery {
  vehicle: string;
  /** Inclusive ISO lower bound. Paging stops here. */
  since?: string;
  /** Exclusive ISO upper bound — the cursor from the previous page. */
  before?: string;
  types?: VehicleEventType[];
  /** Injectable clock; the routes leave it unset. */
  now?: Date;
}

/**
 * Fetch one window from every source concurrently.
 *
 * Sources may over-fetch at the edges (see VehicleHistorySource), so every
 * returned event is re-checked against the window here — that is what keeps
 * the cursor arithmetic honest no matter how loose a source's SQL predicate is.
 */
async function fetchSlice(
  sources: readonly VehicleHistorySource[],
  ref: VehicleRef,
  slice: TimeRange,
  failedSources: Set<VehicleEventType>,
): Promise<VehicleTimelineEvent[]> {
  const settled = await Promise.allSettled(sources.map((s) => s.fetch(ref, slice)));
  const events: VehicleTimelineEvent[] = [];

  for (const [index, result] of settled.entries()) {
    if (result.status === 'fulfilled') {
      events.push(...result.value.filter((e) => withinRange(e, slice)));
    } else {
      failedSources.add(sources[index].type);
      console.error(
        `[vehicle-history] source '${sources[index].type}' failed for ${ref.vehicleNumber}:`,
        result.reason,
      );
    }
  }

  return events;
}

/**
 * One page of a vehicle's timeline, newest first.
 *
 * Windowing: the first slice reaches 90 days back from the cursor, and the
 * schedule keeps widening until the page holds {@link MIN_PAGE_EVENTS} events
 * or it hits the caller's `since` floor — a vehicle that sat idle for two
 * years still returns a full page instead of a run of empty ones.
 */
export async function getVehicleHistory(query: VehicleHistoryQuery): Promise<VehicleHistoryPage> {
  const { ref } = await resolveVehicle(query.vehicle);
  const sources = sourcesFor(query.types ?? [...VEHICLE_EVENT_TYPES]);

  const windowEnd = query.before ? new Date(query.before) : (query.now ?? new Date());
  const floor = query.since ? new Date(query.since) : EPOCH;
  const slices = sliceSchedule(windowEnd, floor);

  const collected: VehicleTimelineEvent[] = [];
  const failedSources = new Set<VehicleEventType>();
  let exhausted = true;
  let nextBefore: string | null = null;

  for (const slice of slices) {
    // Slices MUST run serially: each 90-day slice fans out to all sources in
    // parallel inside fetchSlice, and the loop early-exits once the page is
    // full — prefetching every older slice would read years of history for a
    // one-page response.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- serial cursor pagination with early exit; per-slice source fan-out is already parallel
    collected.push(...await fetchSlice(sources, ref, slice, failedSources));

    if (slice.from.getTime() <= floor.getTime()) {
      exhausted = true;
      break;
    }
    // More history exists below this slice; remember where to resume in case
    // we stop here, and stop as soon as the page is full enough.
    exhausted = false;
    nextBefore = slice.from.toISOString();
    if (collected.length >= MIN_PAGE_EVENTS) break;
  }

  return {
    events: sortAndDedupe(collected),
    nextBefore: exhausted ? null : nextBefore,
    ...(failedSources.size ? { failedSources: [...failedSources] } : {}),
  };
}

/** A workbook has to fit in memory and in Excel. A vehicle with more history
 *  than this is pathological; the export says so rather than truncating in
 *  silence. */
export const EXPORT_EVENT_CAP = 5000;

export interface VehicleHistoryExport {
  summary: Awaited<ReturnType<typeof resolveVehicle>>['summary'];
  events: VehicleTimelineEvent[];
  truncated: boolean;
}

/**
 * The whole filtered timeline in one go, for the xlsx download.
 *
 * Unlike {@link getVehicleHistory} this never stops early on event count — the
 * download is the complete record for the chosen filters — but it does stop at
 * {@link EXPORT_EVENT_CAP}.
 */
export async function getVehicleHistoryExport(
  query: VehicleHistoryQuery,
): Promise<VehicleHistoryExport> {
  const { ref, summary } = await resolveVehicle(query.vehicle);
  const sources = sourcesFor(query.types ?? [...VEHICLE_EVENT_TYPES]);

  const windowEnd = query.before ? new Date(query.before) : (query.now ?? new Date());
  const floor = query.since ? new Date(query.since) : EPOCH;

  const slices = sliceSchedule(windowEnd, floor);
  const collected: VehicleTimelineEvent[] = [];
  const failedSources = new Set<VehicleEventType>();
  let truncated = false;

  for (const [index, slice] of slices.entries()) {
    // Serial on purpose — same early-exit pagination as getVehicleHistory;
    // the export stops at EXPORT_EVENT_CAP without reading older slices.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- serial cursor pagination with early exit; per-slice source fan-out is already parallel
    collected.push(...await fetchSlice(sources, ref, slice, failedSources));
    if (collected.length >= EXPORT_EVENT_CAP) {
      // Truncation is "we stopped fetching", not "we collected more than the
      // cap" — dedupe can drop the total back under it while whole slices of
      // older history remain unread.
      truncated = index < slices.length - 1;
      break;
    }
  }

  const ordered = sortAndDedupe(collected);
  if (failedSources.size) throw new Error('History is incomplete. Retry when all sources are available.');
  return {
    summary,
    events: ordered.slice(0, EXPORT_EVENT_CAP),
    truncated: truncated || ordered.length > EXPORT_EVENT_CAP,
  };
}

/**
 * All-time header for a vehicle: who it is, how much happened, and when it
 * starts. `vehicle` is null for a plate neither master knows — its history
 * rows can still be perfectly real, so counts are gathered regardless.
 */
export async function getVehicleHistorySummary(vehicle: string): Promise<VehicleHistorySummary> {
  const { ref, summary } = await resolveVehicle(vehicle);
  // Key results off each source's own `type`, never off its position in the
  // request list — the two agree today only because the registry is ordered.
  const sources = sourcesFor([...VEHICLE_EVENT_TYPES]);
  const [settled, accidents] = await Promise.all([
    Promise.allSettled(sources.map((s) => s.stats(ref))),
    // Accident block (flag-gated, null when off); a failure only loses the block.
    vehicleAccidentSummary(ref.vehicleNumber).catch((error: unknown) => {
      console.error(`[vehicle-history] accident summary failed for ${ref.vehicleNumber}:`, error);
      return null;
    }),
  ]);

  const counts = emptyCounts();
  const earliestSeen: string[] = [];
  let totalEvents = 0;
  const failedSources: VehicleEventType[] = [];

  for (const [index, result] of settled.entries()) {
    const type = sources[index].type;
    if (result.status === 'fulfilled') {
      counts[type] = result.value.count;
      totalEvents += result.value.count;
      if (result.value.earliest) earliestSeen.push(result.value.earliest);
    } else {
      failedSources.push(type);
      console.error(
        `[vehicle-history] stats for source '${type}' failed for ${ref.vehicleNumber}:`,
        result.reason,
      );
    }
  }

  return {
    vehicle: summary,
    counts,
    // ISO-8601 UTC strings sort lexicographically in timestamp order.
    firstEventAt: earliestSeen.length > 0 ? earliestSeen.sort()[0] : null,
    totalEvents,
    ...(failedSources.length ? { failedSources } : {}),
    ...(accidents ? { accidents } : {}),
  };
}

export { resolveVehicle, suggestVehicles } from './vehicle';
