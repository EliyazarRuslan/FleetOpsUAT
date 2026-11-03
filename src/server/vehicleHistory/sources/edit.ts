// Vehicle History source — who edited what (`fc_audit_log`).
//
// The audit table is keyed by (module, record_id), and each module keys its
// records differently, so correlating rows back to ONE vehicle needs a
// per-module rule:
//
//   detailing      record_id = fc_detailing_jobs.id      → subquery by plate
//   accidents      record_id = fc_accident_cases.id      → subquery by plate
//   fleet-listing  record_id = the plate itself (PATCH /api/fleet) OR the
//                  canonical vehicles.id (PATCH /api/fleet/[id]/status and
//                  /override) — the same module logs BOTH id spaces, so match
//                  either.
//
// Per-field rows are collapsed into one event per editor per 60-second window,
// the same grouping /api/detailing/journey uses, so saving a form with eight
// changed fields reads as one edit rather than eight. Each event carries the
// fields' before → after values, and the editor's display name from `users`
// (read-only LEFT JOIN on user_id).
import { getReadPool, sql } from '@/lib/db';
import { getAccessModule } from '@/lib/accessCatalog';
import type { SourceStats, TimeRange, VehicleFieldChange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, event, metaOf, oneLine, toIso } from '../util';

/** Audit modules whose records can be traced back to a single vehicle. The
 *  MATCH_CLAUSE below spells out the rule for each one. */
type TraceableModule = 'detailing' | 'fleet-listing' | 'accidents';

const MODULE_LABELS: Record<TraceableModule, string> = {
  detailing: 'Command Center',
  'fleet-listing': 'Fleet Listing',
  accidents: 'Accidents',
};

const MODULE_LINKS: Record<TraceableModule, string> = {
  detailing: '/command-center',
  'fleet-listing': '/fleet',
  accidents: '/accidents',
};

/** field_name → the label admins see in Access Control, so the detail line
 *  reads "CCE, Workshop" rather than "cceOwner, workshop". */
function fieldLabel(module: string, field: string | null): string | null {
  if (!field) return null;
  const catalog = getAccessModule(module);
  return catalog?.fields.find((f) => f.key === field)?.label ?? field;
}

const MATCH_CLAUSE = `
  (
    (a.module = 'detailing'
      AND a.record_id IN (SELECT id FROM fc_detailing_jobs WHERE vehicle_number = @plate))
    OR (a.module = 'accidents'
      AND a.record_id IN (SELECT id FROM fc_accident_cases WHERE vehicle_number = @plate))
    OR (a.module = 'fleet-listing'
      AND (a.record_id = @plate OR (@vid IS NOT NULL AND a.record_id = @vid)))
  )
`;

interface AuditRow {
  module: string;
  record_id: string | null;
  field_name: string | null;
  /** users.full_name for the editor (LEFT JOIN on user_id), when known. */
  user_full_name?: string | null;
  user_name: string | null;
  user_email: string | null;
  old_value?: string | null;
  new_value?: string | null;
  action: string | null;
  created_at: Date | null;
  summary: string | null;
}

/** A Last Servicing correction (PATCH /api/fleet/[id]/servicing) writes its
 *  figures and the mandatory reason into the audit summary; the burst that
 *  carries it is headlined as the correction rather than a generic edit. */
const SERVICING_FIELD = 'lastServicingMileage';
const SERVICING_PREFIX = 'Last servicing corrected ';
const REASON_SEPARATOR = ' — ';

const GROUP_WINDOW_MS = 60_000;

interface EditGroup {
  at: Date;
  first: Date;
  who: string;
  module: string;
  recordId: string;
  fields: Set<string>;
  /** field → value before the burst (oldest row) and after it (newest row). */
  values: Map<string, { from: string | null; to: string | null }>;
  /** The correction's summary line, when this burst is one. */
  servicing?: string;
}

const VALUE_MAX = 80;

function valueOf(raw: string | null | undefined): string | null {
  return oneLine(raw, VALUE_MAX) ?? null;
}

/** Rows arrive newest-first: the first row of a field holds its "after",
 *  each older row moves its "before" back. */
function recordValue(group: EditGroup, row: AuditRow): void {
  if (!row.field_name) return;
  const prev = group.values.get(row.field_name);
  group.values.set(row.field_name, {
    from: valueOf(row.old_value),
    to: prev ? prev.to : valueOf(row.new_value),
  });
}

/** Display name for the editor: users.full_name, then the logged name, then the email. */
function editorOf(row: AuditRow): string {
  return oneLine(row.user_full_name) ?? oneLine(row.user_name) ?? oneLine(row.user_email) ?? 'Unknown';
}

/** Collapse per-field rows into per-editor bursts. Rows arrive newest-first,
 *  so a group's `at` is its newest row and `first` its oldest. */
function group(rows: readonly AuditRow[]): EditGroup[] {
  const groups: EditGroup[] = [];

  for (const row of rows) {
    if (!row.created_at || Number.isNaN(row.created_at.getTime())) continue;
    const at = row.created_at;

    const who = editorOf(row);
    const recordId = row.record_id ?? '';
    const last = groups[groups.length - 1];
    const sameBurst = last
      && last.who === who
      && last.module === row.module
      && last.recordId === recordId
      && last.first.getTime() - at.getTime() < GROUP_WINDOW_MS;

    const servicing = row.field_name === SERVICING_FIELD && row.summary?.startsWith(SERVICING_PREFIX)
      ? row.summary
      : undefined;
    const target: EditGroup = sameBurst ? last : {
      at, first: at, who, module: row.module, recordId, fields: new Set(), values: new Map(),
    };
    if (!sameBurst) groups.push(target);
    target.first = at;
    if (row.field_name) target.fields.add(row.field_name);
    if (servicing) target.servicing = servicing;
    recordValue(target, row);
  }

  return groups;
}

/** Changed fields with a before or after value, labelled for admins. */
function changesOf(g: EditGroup): VehicleFieldChange[] {
  return [...g.values.entries()].flatMap(([field, v]) => {
    if (v.from === null && v.to === null) return [];
    return [{ field: fieldLabel(g.module, field) ?? field, from: v.from, to: v.to }];
  });
}

const MAX_INLINE_CHANGES = 3;

/** "Workshop: A → B · CCE: — → TAN" when every changed field carries values. */
function changeLine(changes: readonly VehicleFieldChange[], fieldCount: number): string | null {
  if (changes.length === 0 || changes.length > MAX_INLINE_CHANGES || changes.length !== fieldCount) return null;
  return changes.map((c) => `${c.field}: ${c.from ?? '—'} → ${c.to ?? '—'}`).join(' · ');
}

/** "119,628 → 116,000 km (…) — reason" from the stored summary, and the reason alone. */
function servicingLines(summary: string): { detail: string; reason: string | null } {
  const detail = summary.slice(SERVICING_PREFIX.length);
  const sep = detail.indexOf(REASON_SEPARATOR);
  return { detail, reason: sep === -1 ? null : detail.slice(sep + REASON_SEPARATOR.length) };
}

export const editSource: VehicleHistorySource = {
  type: 'edit',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();

    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      // The busiest query in the feature: fc_audit_log is one row per changed
      // field across the whole system. Newest-first with a cap, so a heavily
      // edited vehicle bounds its slice instead of pulling every field change
      // it ever had into memory.
      .query<AuditRow>(`
        SELECT TOP (${ROW_CAP})
               a.module, a.record_id, a.field_name, a.user_name, a.user_email,
               u.full_name AS user_full_name,
               a.old_value, a.new_value,
               a.action, a.created_at, a.summary
        FROM fc_audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        WHERE a.created_at >= @from AND a.created_at < @to
          AND ${MATCH_CLAUSE}
        ORDER BY a.created_at DESC
      `);

    return compact(group(result.recordset).map((g) => {
      const labels = [...g.fields]
        .map((f) => fieldLabel(g.module, f))
        .filter((l): l is string => l !== null);
      const shown = labels.slice(0, 6).join(', ');
      const extra = labels.length > 6 ? ` +${labels.length - 6} more` : '';
      // MATCH_CLAUSE only ever returns the three traceable modules, but the
      // DB column is a plain string — fall back rather than trust the cast.
      const moduleLabel = MODULE_LABELS[g.module as TraceableModule] ?? g.module;
      const moduleLink: string | undefined = MODULE_LINKS[g.module as TraceableModule];
      const servicing = g.servicing ? servicingLines(g.servicing) : null;
      const changes = changesOf(g);
      const inline = changeLine(changes, labels.length);
      const listed = labels.length > 0 ? `${moduleLabel} — ${shown}${extra}` : moduleLabel;

      return event(g.at, {
        // The burst's newest timestamp plus its identity makes a stable id:
        // the same query always regroups the same rows the same way.
        id: `edit:${g.module}:${g.recordId}:${g.at.toISOString()}:${g.who}`,
        type: 'edit',
        title: servicing ? 'Last servicing corrected' : `Edited by ${g.who}`,
        actor: g.who,
        detail: servicing ? servicing.detail : inline ? `${moduleLabel} — ${inline}` : listed,
        link: moduleLink,
        // The audit record id is an internal key — it stays in `id`, never on screen.
        meta: metaOf({
          Module: moduleLabel,
          'Fields changed': labels.length > 0 ? labels.join(', ') : null,
          Reason: servicing?.reason ?? null,
        }),
        ...(changes.length > 0 ? { changes } : {}),
      });
    }));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    // Distinct editor-minute bursts, matching how `fetch` groups them closely
    // enough for a header count without replaying the 60s windowing in SQL.
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) AS total, MIN(bursts.first_at) AS earliest FROM (
          SELECT a.module, a.record_id, a.user_email,
                 DATEDIFF(MINUTE, '2000-01-01', a.created_at) AS minute_bucket,
                 MIN(a.created_at) AS first_at
          FROM fc_audit_log a
          WHERE ${MATCH_CLAUSE}
          GROUP BY a.module, a.record_id, a.user_email,
                   DATEDIFF(MINUTE, '2000-01-01', a.created_at)
        ) bursts
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
