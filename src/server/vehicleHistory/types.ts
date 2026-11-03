// Vehicle History — the wire contract and the source-plugin shape.
//
// One vehicle number in, everything that ever happened to it out. Nothing is
// stored: every source federates an on-demand query against the table that
// already owns that part of the vehicle's life (detailing jobs, recoveries,
// workshop visits, accidents, rentals, replacement-chain hops, washes,
// inspections, LTA docs, edits).
//
// The client codes against `VehicleTimelineEvent` verbatim — treat every field
// here as public API.
import type { VehicleAccidentSummary } from '@/server/accidents/vehicleSummary';

export const VEHICLE_EVENT_TYPES = [
  'job', 'breakdown', 'workshop', 'accident', 'rental', 'replacement', 'wash', 'inspection',
  'lta', 'edit', 'condition',
] as const;

export type VehicleEventType = (typeof VEHICLE_EVENT_TYPES)[number];

export interface VehicleTimelineEvent {
  /** Stable and unique per event, e.g. `job:<id>:completed` / `edit:<hash>`.
   *  Stable across refetches so the client can key rows and dedupe pages. */
  id: string;
  /** ISO timestamp the event happened at. */
  at: string;
  type: VehicleEventType;
  /** Human headline, e.g. 'Detailing job completed'. */
  title: string;
  /** Who did it, when known. */
  actor?: string;
  /** One-line context — scope, workshop, amount, reason. */
  detail?: string;
  /** Dashboard deep link, only ever a route that exists. */
  link?: string;
  /** `/uploads/…` or `/api/uploads/…` image urls. */
  photos?: string[];
  /** Extra label:value pairs rendered in the expanded row. */
  meta?: Record<string, string>;
  /** Edit events: each changed field with its value before and after (null = blank). */
  changes?: VehicleFieldChange[];
}

/** One field an edit changed — labels as admins see them in Access Control. */
export interface VehicleFieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

/** The vehicle a timeline is being built for, resolved once and shared by
 *  every source. `vehicleId` is the canonical `vehicles.id` (cuid) and is null
 *  when the plate exists only in the legacy `fc_fleet_listing` master — the
 *  Prisma-side sources contribute nothing in that case rather than failing. */
export interface VehicleRef {
  /** Normalised plate (upper-cased, trimmed). */
  vehicleNumber: string;
  vehicleId: string | null;
}

/** Half-open window `[from, to)`. Every source query is bounded by one. */
export interface TimeRange {
  from: Date;
  to: Date;
}

/**
 * One federated source of vehicle history.
 *
 * `fetch` MAY over-fetch at the edges (a row whose lifecycle spans the window
 * yields several events, only some of them inside it) — the orchestrator
 * re-filters every returned event against the window, so a source only has to
 * bound its query tightly enough to stay fast.
 */
export interface VehicleHistorySource {
  type: VehicleEventType;
  fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]>;
  /** All-time header figures. One aggregate query per source — the count and
   *  the earliest timestamp come back together rather than costing a round
   *  trip each. */
  stats(ref: VehicleRef): Promise<SourceStats>;
}

export interface SourceStats {
  count: number;
  /** ISO timestamp of this source's oldest event, or null when it has none. */
  earliest: string | null;
}

export interface VehicleSummary {
  vehicleNumber: string;
  model: string | null;
  company: string | null;
  cceOwner: string | null;
  status: string | null;
}

export interface VehicleHistorySummary {
  failedSources?: VehicleEventType[];
  /** Null when the plate is unknown to both vehicle masters — events may
   *  still exist (a decommissioned plate keeps its history). */
  vehicle: VehicleSummary | null;
  counts: Record<VehicleEventType, number>;
  firstEventAt: string | null;
  totalEvents: number;
  /** Accident-management block; absent while the flag is off. */
  accidents?: VehicleAccidentSummary;
}

export interface VehicleHistoryPage {
  failedSources?: VehicleEventType[];
  events: VehicleTimelineEvent[];
  /** Exclusive ISO cursor for the next (older) page; null when the timeline is
   *  exhausted or the caller's `since` floor was reached. */
  nextBefore: string | null;
}

export interface VehicleSuggestion {
  vehicleNumber: string;
  model: string | null;
}
