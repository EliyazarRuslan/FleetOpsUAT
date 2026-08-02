// Vehicle History source — replacement chain hops (`fc_replacement_events`).
//
// One contract vehicle (the ROOT) is covered by a sequence of pool vehicles
// over time; every hop is a row here. A plate can appear on a hop in either
// direction, and both are part of that plate's history:
//
//   as ROOT   — "Covered by B",         "B released — replaced by C"
//   as COVER  — "Started covering A",   "Stopped covering A — replaced by C"
//
// Keyed on the plate, not on `vehicles.id`: the chain table has always spoken
// in plates, so a vehicle known only to the legacy listing still gets its chain.
//
// Old rows are sparse — the reason and breakdown-case columns arrived after the
// backfill — so the meta states them as an em dash rather than dropping the
// label and leaving the reader unsure whether the hop had no reason or the
// column simply went unread.
import { getReadPool, sql } from '@/lib/db';
import { coverDays } from '@/server/replacements/duration';
import { parseReplacementReason } from '@/lib/replacementReasons';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, rowsOf, toIso } from '../util';

const LINK = '/replacements';

/** Stated for a column an old row never filled in. */
const UNKNOWN = '—';

interface HopRow {
  id: number;
  root_vehicle: string;
  covering_vehicle: string;
  replaced_vehicle: string | null;
  reason: string | null;
  source: string | null;
  breakdown_case_id: string | null;
  assigned_at: Date | null;
  assigned_by: string | null;
  released_at: Date | null;
  released_by: string | null;
  released_status: string | null;
  /** The cover that took over this root after this hop, when there was one. */
  next_cover: string | null;
}

/**
 * Hops touching the window, in either direction, each carrying the cover that
 * succeeded it.
 *
 * The successor is resolved chronologically within the same root rather than
 * through `replaced_vehicle`: that column is only set when the new cover was a
 * direct swap, so a root released and re-covered later would otherwise show no
 * successor at all.
 *
 * Window predicate mirrors the breakdown source — a hop is in range when its
 * life overlaps the slice, not only when it started inside it.
 */
const SELECT_HOPS = `
  IF OBJECT_ID('fc_replacement_events', 'U') IS NOT NULL
    SELECT TOP (${ROW_CAP})
           e.id, e.root_vehicle, e.covering_vehicle, e.replaced_vehicle, e.reason,
           e.source, e.breakdown_case_id, e.assigned_at, e.assigned_by,
           e.released_at, e.released_by, e.released_status,
           (SELECT TOP 1 n.covering_vehicle
              FROM fc_replacement_events n
             WHERE n.root_vehicle = e.root_vehicle
               AND (n.assigned_at > e.assigned_at
                    OR (n.assigned_at = e.assigned_at AND n.id > e.id))
             ORDER BY n.assigned_at ASC, n.id ASC) AS next_cover
    FROM fc_replacement_events e
    WHERE (e.root_vehicle = @plate OR e.covering_vehicle = @plate)
      AND e.assigned_at < @to
      AND (e.released_at IS NULL OR e.released_at >= @from)
    ORDER BY e.assigned_at DESC
`;

const COUNT_HOPS = `
  IF OBJECT_ID('fc_replacement_events', 'U') IS NOT NULL
    SELECT COUNT(*) + COUNT(released_at) AS total, MIN(assigned_at) AS earliest
    FROM fc_replacement_events
    WHERE root_vehicle = @plate OR covering_vehicle = @plate
`;

/**
 * Reason as a reader-friendly label: the column stores a bare code
 * ("BREAKDOWN") or "OTHER: <free text>", and legacy rows hold arbitrary text
 * or nothing. parseReplacementReason handles all three shapes.
 */
function reasonLabel(raw: string | null): string | undefined {
  // parseReplacementReason renders an em dash for "no reason"; this source
  // distinguishes absent (omit the line entirely) from present, and metaOf
  // applies its own UNKNOWN placeholder.
  if (!raw?.trim()) return undefined;
  return parseReplacementReason(raw).label;
}

/** Meta shared by a hop's start and end events. */
function hopMeta(row: HopRow, now: Date): Record<string, string> | undefined {
  return metaOf({
    Root: row.root_vehicle,
    Cover: row.covering_vehicle,
    'Took over from': row.replaced_vehicle ?? UNKNOWN,
    Reason: reasonLabel(row.reason) ?? UNKNOWN,
    'Breakdown case': row.breakdown_case_id ?? UNKNOWN,
    Source: row.source ?? UNKNOWN,
    'Days on cover': coverDays(row.assigned_at, row.released_at, now) ?? UNKNOWN,
    // released_at is what decides whether a hop is over; a released_status
    // left behind on an open row is stale data, not a state.
    'Released status': row.released_at ? (row.released_status ?? UNKNOWN) : 'Still on cover',
  });
}

/** "— replaced by C" when a successor took the root over, else nothing. */
function successorSuffix(row: HopRow): string {
  return row.next_cover ? ` — replaced by ${row.next_cover}` : '';
}

function eventsForHop(row: HopRow, plate: string, now: Date): (VehicleTimelineEvent | null)[] {
  const meta = hopMeta(row, now);
  const reason = reasonLabel(row.reason);
  const out: (VehicleTimelineEvent | null)[] = [];

  // A hop is read from whichever end the searched plate sits on. Both, in the
  // pathological case of a row where root and cover are the same plate.
  if (row.root_vehicle === plate) {
    out.push(
      event(row.assigned_at, {
        id: `replacement:${row.id}:root-assigned`,
        type: 'replacement',
        title: `Covered by ${row.covering_vehicle}`,
        actor: oneLine(row.assigned_by),
        detail: detailLine(reason, row.replaced_vehicle ? `took over from ${row.replaced_vehicle}` : null),
        link: LINK,
        meta,
      }),
      event(row.released_at, {
        id: `replacement:${row.id}:root-released`,
        type: 'replacement',
        title: `${row.covering_vehicle} released${successorSuffix(row)}`,
        actor: oneLine(row.released_by),
        detail: detailLine(row.released_status, reason),
        link: LINK,
        meta,
      }),
    );
  }

  if (row.covering_vehicle === plate) {
    out.push(
      event(row.assigned_at, {
        id: `replacement:${row.id}:cover-assigned`,
        type: 'replacement',
        title: `Started covering ${row.root_vehicle}`,
        actor: oneLine(row.assigned_by),
        detail: detailLine(reason, row.replaced_vehicle ? `took over from ${row.replaced_vehicle}` : null),
        link: LINK,
        meta,
      }),
      event(row.released_at, {
        id: `replacement:${row.id}:cover-released`,
        type: 'replacement',
        title: `Stopped covering ${row.root_vehicle}${successorSuffix(row)}`,
        actor: oneLine(row.released_by),
        detail: detailLine(row.released_status, reason),
        link: LINK,
        meta,
      }),
    );
  }

  return out;
}

export const replacementChainSource: VehicleHistorySource = {
  type: 'replacement',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();
    const result = await pool.request()
      .input('plate', sql.NVarChar(20), ref.vehicleNumber)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query<HopRow>(SELECT_HOPS);

    // One clock for the whole slice, so two open hops on the same page can
    // never disagree about how long "still on cover" has been.
    const now = new Date();
    return compact(rowsOf(result).flatMap((row) => eventsForHop(row, ref.vehicleNumber, now)));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    const result = await pool.request()
      .input('plate', sql.NVarChar(20), ref.vehicleNumber)
      // COUNT(col) skips nulls — one event per hop, plus one per release.
      .query<{ total: number; earliest: Date | null }>(COUNT_HOPS);
    const row = rowsOf(result)[0];
    return { count: row?.total ?? 0, earliest: toIso(row?.earliest) };
  },
};
