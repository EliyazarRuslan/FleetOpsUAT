// Replacement-chain loader — fc_replacement_events, one row per hop.
//
// The chain is the record of how long a customer's contract vehicle spent on
// someone else's plate: root_vehicle is the contract vehicle, covering_vehicle
// the pool car standing in for it, replaced_vehicle the cover this hop took
// over from, and released_at NULL means the hop is still running.
//
// There is no money on a hop and none may be invented here: the cost dimension
// these reports carry is DURATION (days on cover) and hop count.
import { getReadPool, sql } from '@/lib/db';
import { sgDayRange } from '@/lib/sgTime';
import { coverDays } from '@/server/replacements/duration';
import type { ReportRange } from './types';

/** Ceiling on one report's hop set — far above any real range, and a guard
 *  against a 400-day window pulling the whole table through the read pool. */
const HOP_CAP = 20000;

/** Stated wherever a hop column was never filled in. Old rows predate the
 *  reason and breakdown-case columns; a blank cell would read as "no reason". */
export const NOT_RECORDED = '(not recorded)';

/** Hops are counted whole. A hop that straddles the range edge is included at
 *  its full length rather than clipped, so a root's days never depend on where
 *  the reader happened to put the window. */
export const HOP_RANGE_NOTE =
  'A hop is included when it overlaps the selected range. Days on cover are counted over the '
  + 'hop\'s full length (Singapore calendar days), not clipped to the range, and an open hop is '
  + 'counted up to today. Replacement hops carry no cost figure — duration and hop count are the '
  + 'only measures available.';

export interface HopRow {
  id: number;
  rootVehicle: string;
  coveringVehicle: string;
  replacedVehicle: string;
  reason: string;
  source: string;
  breakdownCaseId: string;
  assignedAt: Date | null;
  assignedBy: string;
  releasedAt: Date | null;
  releasedBy: string;
  releasedStatus: string;
  /** True while released_at is NULL — this hop is the root's current cover. */
  active: boolean;
  /** Whole Singapore days on cover; null when assigned_at is unusable. */
  days: number | null;
}

/**
 * Every hop overlapping the range, oldest first within each root.
 *
 * Guarded with OBJECT_ID: fc_replacement_events arrives via a migration script,
 * so an environment that has not run it yields no rows instead of a 500.
 */
export async function loadHops(range: ReportRange, now: Date = new Date()): Promise<HopRow[]> {
  const pool = await getReadPool();
  const from = sgDayRange(range.from).start;
  const to = sgDayRange(range.to).end;

  const result = await pool
    .request()
    .input('from', sql.DateTime2, from)
    .input('to', sql.DateTime2, to)
    .query(`
      IF OBJECT_ID('fc_replacement_events', 'U') IS NOT NULL
        SELECT TOP (${HOP_CAP})
               id, root_vehicle, covering_vehicle, replaced_vehicle, reason, source,
               breakdown_case_id, assigned_at, assigned_by, released_at, released_by,
               released_status
        FROM fc_replacement_events
        WHERE assigned_at < @to AND (released_at IS NULL OR released_at >= @from)
        ORDER BY root_vehicle, assigned_at
    `);

  return (result.recordset ?? []).map((row: Record<string, unknown>) => ({
    id: Number(row.id ?? 0),
    rootVehicle: str(row.root_vehicle),
    coveringVehicle: str(row.covering_vehicle),
    replacedVehicle: str(row.replaced_vehicle),
    reason: str(row.reason),
    source: str(row.source),
    breakdownCaseId: str(row.breakdown_case_id),
    assignedAt: date(row.assigned_at),
    assignedBy: str(row.assigned_by),
    releasedAt: date(row.released_at),
    releasedBy: str(row.released_by),
    releasedStatus: str(row.released_status),
    active: date(row.released_at) === null,
    days: coverDays(date(row.assigned_at), date(row.released_at), now),
  }));
}

/** Reason as written, or the sparse-column marker. */
export function reasonOf(hop: HopRow): string {
  return hop.reason || NOT_RECORDED;
}

/** Days on cover for summing — an unusable assigned_at contributes nothing. */
export function daysOf(hop: HopRow): number {
  return hop.days ?? 0;
}

function str(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function date(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}
