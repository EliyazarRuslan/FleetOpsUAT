// Vehicle History — pre-open QC events (spec 2026-11-02, plan Task 4.16).
//
// The pre-open's audit trail (fc_preopen_events) folded into the condition
// source, the same way ./accidentIncidents folds into ./accident: no new
// VEHICLE_EVENT_TYPES entry, so the chip filter and export contract are
// unchanged. Only the milestones a vehicle reader cares about appear
// (submitted, QC pass / fail, override, sign-off used, sign-off lapsed);
// action-level moves stay on the check. Only used while the flag is on and the
// pre-open schema exists — flag off never probes the schema.
import { getReadPool, sql } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { preopenCheckHref, type PreopenEventKind } from '@/lib/preopen/types';
import { hasPreopenQcSchema } from '@/server/preopen/schema';
import type { TimeRange, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, normalizePlate, oneLine } from '../util';

type Pool = Awaited<ReturnType<typeof getReadPool>>;

export async function preopenHistoryOn(pool: Pool): Promise<boolean> {
  return preopenQcEnabled() && hasPreopenQcSchema(pool);
}

export interface PreopenHistoryRow {
  event_id: string;
  check_id: string | null;
  ref: string | null;
  kind: PreopenEventKind;
  from_value: string | null;
  to_value: string | null;
  note: string | null;
  actor_name: string | null;
  at: Date | null;
}

const TIMELINE_KINDS = ['CREATED', 'QC_PASS', 'QC_FAIL', 'OVERRIDE', 'CONSUMED', 'LAPSED'] as const;
type TimelineKind = (typeof TIMELINE_KINDS)[number];
/** Built from the constant above only — never from input. */
const KINDS_SQL = `(${TIMELINE_KINDS.map((k) => `'${k}'`).join(', ')})`;

const TITLE: Record<TimelineKind, string> = {
  CREATED: 'Pre-open check submitted',
  QC_PASS: 'Pre-open QC passed',
  QC_FAIL: 'Pre-open QC failed',
  OVERRIDE: 'Pre-open check overridden',
  CONSUMED: 'Pre-open sign-off used',
  LAPSED: 'Pre-open sign-off lapsed',
};

const isTimelineKind = (k: string): k is TimelineKind => (TIMELINE_KINDS as readonly string[]).includes(k);

function detailOf(r: PreopenHistoryRow): string | undefined {
  switch (r.kind) {
    case 'CREATED': return undefined; // to_value is the ref, already in meta
    case 'QC_PASS': return detailLine('Ready for Delivery', r.note ? `signed ${r.note}` : null);
    case 'OVERRIDE': return detailLine(r.to_value, r.note);
    default: return detailLine(r.note);
  }
}

export function preopenTimelineEvent(r: PreopenHistoryRow, plate: string): VehicleTimelineEvent | null {
  return event(r.at, {
    id: `preopen:${r.check_id ?? plate}:${r.event_id}`,
    type: 'condition',
    title: isTimelineKind(r.kind) ? TITLE[r.kind] : 'Pre-open check updated',
    actor: oneLine(r.actor_name),
    detail: detailOf(r),
    link: r.check_id ? preopenCheckHref(r.check_id) : undefined,
    meta: metaOf({ 'Pre-open ref': r.ref }),
  });
}

export async function fetchPreopenEvents(pool: Pool, plate: string, range: TimeRange): Promise<VehicleTimelineEvent[]> {
  const bound = normalizePlate(plate);
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), bound)
    .input('from', sql.DateTime2, range.from)
    .input('to', sql.DateTime2, range.to)
    .query<PreopenHistoryRow>(`
      SELECT TOP (${ROW_CAP}) CAST(e.id AS NVARCHAR(30)) AS event_id, e.check_id, c.ref, e.kind,
             e.from_value, e.to_value, e.note, e.at,
             COALESCE(NULLIF(u.full_name, ''), NULLIF(mu.full_name, ''), mu.email) AS actor_name
      FROM fc_preopen_events e
      LEFT JOIN fc_preopen_checks c ON c.id = e.check_id
      LEFT JOIN users u ON u.id = e.actor_user_id
      LEFT JOIN mobile_users mu ON mu.id = e.actor_mobile_user_id
      WHERE e.vehicle_number = @plate AND e.kind IN ${KINDS_SQL}
        AND e.at >= @from AND e.at < @to
      ORDER BY e.at DESC, e.id DESC`);
  return compact(result.recordset.map((r) => preopenTimelineEvent(r, bound)));
}

/** Event count + earliest, matching what fetchPreopenEvents can return. */
export async function preopenEventStats(pool: Pool, plate: string): Promise<{ total: number; earliest: Date | null }> {
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), normalizePlate(plate))
    .query<{ total: number; earliest: Date | null }>(`
      SELECT COUNT(*) AS total, MIN(at) AS earliest
      FROM fc_preopen_events WHERE vehicle_number = @plate AND kind IN ${KINDS_SQL}`);
  return result.recordset[0] ?? { total: 0, earliest: null };
}
