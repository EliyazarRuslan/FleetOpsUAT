import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';

/**
 * Read-time record labels for the audit log. `fc_audit_log.record_id` holds a
 * cuid / GUID / int that means nothing to a reader, so each page of rows is
 * resolved to the plate and/or business reference it points at, plus a link
 * target. Nothing is written; unknown tables simply get no label.
 */

export interface RecordRef {
  plate: string | null;
  ref: string | null;
}

/** Tables whose record_id already *is* the plate. */
const PLATE_ID_TABLES = new Set(['fc_fleet_listing', 'fc_vehicle_availability']);

/** Settings-owned tables → the settings section that edits them. */
const SETTINGS_SECTION: Record<string, string> = {
  fc_field_permissions: 'access-control',
  nav_access: 'access-control',
  fc_custom_roles: 'access-control',
  fc_hidden_roles: 'access-control',
  fc_form_field_rules: 'required-fields',
  fc_slot_capacity: 'workshops',
};

const VEHICLE_PLATE = '(SELECT TOP 1 v.vehicle_number FROM vehicles v WHERE v.id = x.vehicle_id)';

/**
 * table → SELECT returning (rid, plate, ref) for `x` rows whose id is in
 * `__IDS__`. Identifiers are constants; ids are always bound parameters.
 * Ids are compared as NVARCHAR so int / GUID keys match the text record_id.
 */
const LOOKUPS: Record<string, string> = {
  fc_detailing_jobs: 'SELECT x.id AS rid, x.vehicle_number AS plate, NULL AS ref FROM fc_detailing_jobs x',
  detailing_reports: 'SELECT x.id AS rid, x.vehicle_number AS plate, x.reference AS ref FROM detailing_reports x',
  fc_accident_cases: 'SELECT x.id AS rid, x.vehicle_number AS plate, x.mx_accident_no AS ref FROM fc_accident_cases x',
  fc_lta_inspections: 'SELECT x.id AS rid, x.vehicle_number AS plate, NULL AS ref FROM fc_lta_inspections x',
  bookings: 'SELECT CAST(x.id AS NVARCHAR(100)) AS rid, NULL AS plate, x.assetnum AS ref FROM bookings x',
  BreakdownCase: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, NULL AS ref FROM breakdown_cases x`,
  WorkshopJob: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, x.work_order_number AS ref FROM workshop_jobs x`,
  Job: 'SELECT x.id AS rid, (SELECT TOP 1 v.vehicle_number FROM vehicles v WHERE v.id = x.source_vehicle_id) AS plate, x.external_reference AS ref FROM jobs x',
  quotations: 'SELECT CAST(x.id AS NVARCHAR(100)) AS rid, x.vehicle_regno AS plate, x.quotation_ref AS ref FROM quotations x',
  fc_customer_charges: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, x.charge_ref AS ref FROM fc_customer_charges x`,
  fc_customer_claims: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, x.claim_ref AS ref FROM fc_customer_claims x`,
  fc_vouchers: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, x.voucher_ref AS ref FROM fc_vouchers x`,
  fc_call_intakes: `SELECT x.id AS rid, ${VEHICLE_PLATE} AS plate, x.customer_name AS ref FROM fc_call_intakes x`,
  fc_customer_bills: 'SELECT CAST(x.id AS NVARCHAR(100)) AS rid, NULL AS plate, x.bill_ref AS ref FROM fc_customer_bills x',
  users: "SELECT CAST(x.id AS NVARCHAR(100)) AS rid, NULL AS plate, COALESCE(NULLIF(LTRIM(RTRIM(x.full_name)), ''), x.email) AS ref FROM users x",
};

/** Id column expression per lookup, for the WHERE … IN filter. */
function idColumn(table: string): string {
  return LOOKUPS[table].includes('CAST(x.id') ? 'CAST(x.id AS NVARCHAR(100))' : 'x.id';
}

export function refKey(table: string, recordId: string): string {
  return `${table}\u0000${recordId}`;
}

const clean = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  return s ? s : null;
};

/** "SGX1234A · Q-00123", or whichever half exists. */
export function recordLabel(ref: RecordRef | undefined): string | null {
  if (!ref) return null;
  if (ref.plate && ref.ref) return `${ref.plate} · ${ref.ref}`;
  return ref.plate ?? ref.ref;
}

/** Where a record should open: the user page, its settings section, or the vehicle's history. */
export function auditRecordHref(table: string | null, recordId: string | null, ref?: RecordRef): string | null {
  if (!table || !recordId) return null;
  if (table === 'users' && /^\d+$/.test(recordId)) return `/settings/users/${recordId}`;
  const section = SETTINGS_SECTION[table];
  if (section) return `/settings?section=${section}`;
  const plate = PLATE_ID_TABLES.has(table) ? recordId : ref?.plate;
  return plate ? `/vehicle-history?${new URLSearchParams({ vehicle: plate })}` : null;
}

type Row = { record_table?: string | null; record_id?: string | null };

/** Distinct record ids per resolvable table. */
export function idsByTable(rows: readonly Row[]): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const row of rows) {
    const table = row.record_table;
    const id = row.record_id?.trim();
    if (!table || !id) continue;
    if (PLATE_ID_TABLES.has(table)) continue;
    if (!LOOKUPS[table]) continue;
    out.set(table, (out.get(table) ?? new Set()).add(id));
  }
  return new Map([...out].map(([t, ids]) => [t, [...ids]]));
}

async function lookupTable(pool: ConnectionPool, table: string, ids: string[]): Promise<Array<[string, RecordRef]>> {
  const req = pool.request();
  const names = ids.map((id, i) => {
    req.input(`r${i}`, sql.NVarChar(100), id);
    return `@r${i}`;
  });
  const result = await req.query(`${LOOKUPS[table]} WHERE ${idColumn(table)} IN (${names.join(', ')})`);
  return (result.recordset as Array<{ rid: unknown; plate: unknown; ref: unknown }>).map((r) => [
    refKey(table, String(r.rid)),
    { plate: clean(r.plate), ref: clean(r.ref) },
  ]);
}

/**
 * Resolve every row's record to a plate / reference. A failed lookup only
 * drops that table's labels — the audit page itself must still load.
 */
export async function resolveRecordRefs(pool: ConnectionPool, rows: readonly Row[]): Promise<Map<string, RecordRef>> {
  const groups = [...idsByTable(rows)];
  const settled = await Promise.all(
    groups.map(([table, ids]) =>
      lookupTable(pool, table, ids).catch((err) => {
        console.error(`[audit] record label lookup failed for ${table}:`, err);
        return [] as Array<[string, RecordRef]>;
      }),
    ),
  );
  const refs = new Map<string, RecordRef>(settled.flat());
  for (const row of rows) {
    if (row.record_table && row.record_id && PLATE_ID_TABLES.has(row.record_table)) {
      refs.set(refKey(row.record_table, row.record_id), { plate: row.record_id.trim(), ref: null });
    }
  }
  return refs;
}
