/**
 * Inline edit of one fc_vehicle_availability row — the server logic behind
 * PATCH /api/vehicle-availability, shared with the damage settlement's
 * "Confirm vehicle status" (spec 2026-10-26 §7, §9: status confirm reuses the
 * vehicle-availability field permission).
 *
 * Whitelist below maps camelCase API fields to columns with their NVARCHAR
 * sizes. status is validated against the canonical Status legend; everything
 * else is free text (Excel-sourced register — dates stored as ISO text).
 * This register is standalone ops data; status changes here deliberately do
 * NOT cascade to vehicle_statuses (values like Interim/Limo have no canonical
 * equivalent).
 */
import { getPool, sql } from '@/lib/db';
import { canonicalAvailabilityStatus } from '@/lib/availabilityStatus';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields } from '@/server/fieldPermissions';
import { rolesOf, type AuthUser } from '@/types/auth';

export const EDITABLE_FIELDS: Record<string, { col: string; max: number }> = {
  status: { col: 'status', max: 60 },
  category: { col: 'category', max: 60 },
  remarks: { col: 'remarks', max: 4000 },
  mileage: { col: 'mileage', max: 120 },
  customer: { col: 'customer', max: 255 },
  dateOut: { col: 'date_out', max: 20 },
  daysOut: { col: 'days_out', max: 20 },
  dateReadyToReturn: { col: 'date_ready_to_return', max: 30 },
  location: { col: 'location', max: 120 },
  ordDate: { col: 'ord_date', max: 20 },
  vepInstall: { col: 'vep_install', max: 60 },
  contractEndDate: { col: 'contract_end_date', max: 20 },
  company: { col: 'company', max: 255 },
  sales: { col: 'sales', max: 100 },
};

export const AUDIT_FIELD_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EDITABLE_FIELDS).map(([k, v]) => [k, v.col]),
);

export type PatchAvailabilityResult =
  | { ok: true; audited: Record<string, string> }
  | { ok: false; status: 400 | 403 | 404; error: string };

/** Field-level RBAC (Settings → Read & Write Access, module vehicle-availability) — deny-by-default; any denied field rejects all. */
export async function deniedAvailabilityFields(user: AuthUser, fields: Record<string, string>): Promise<string[]> {
  const { denied } = await filterEditableFields(rolesOf(user), 'vehicle-availability', fields, AUDIT_FIELD_MAP);
  return denied;
}

/** Status back to Available = unassign — mirror the Replacement Pool clear. Best-effort; never fails the edit. */
async function clearReplacement(pool: Awaited<ReturnType<typeof getPool>>, id: number): Promise<void> {
  try {
    const rowResult = await pool.request()
      .input('rid', sql.Int, id)
      .query('SELECT vehicle_no, replacement_info FROM fc_vehicle_availability WHERE id = @rid');
    const row = rowResult.recordset[0];
    if (!row?.vehicle_no || !row?.replacement_info) return;
    await pool.request()
      .input('rid2', sql.Int, id)
      .query('UPDATE fc_vehicle_availability SET replacement_info = NULL, updated_at = GETDATE() WHERE id = @rid2');
    await pool.request()
      .input('rv', sql.NVarChar(50), row.vehicle_no)
      .query(`
        UPDATE fc_detailing_jobs
        SET replacement_vehicle = NULL, replacement_vehicle_model = NULL, rpl_veh_location = NULL, updated_at = GETDATE()
        WHERE replacement_vehicle = @rv
      `);
    await pool.request()
      .input('rv2', sql.NVarChar(50), row.vehicle_no)
      .query(`
        UPDATE fc_replacement_pool
        SET status = 'Available', replacement_for = NULL, updated_at = GETDATE()
        WHERE vehicle = @rv2 AND status = 'Replacement'
      `);
  } catch (clearErr) {
    console.error('[vehicle-availability status→Available clear]', clearErr);
  }
}

/** Validated SET clauses + audited values, or a 400 message. */
function buildSet(req: sql.Request, fields: [string, string][]): { set: string[]; audited: Record<string, string> } | string {
  const set: string[] = [];
  const audited: Record<string, string> = {};
  for (const [key, rawValue] of fields) {
    const def = EDITABLE_FIELDS[key];
    let value = String(rawValue).trim();
    if (value.length > def.max) return `${key} exceeds ${def.max} characters`;
    if (key === 'status') {
      const canonical = canonicalAvailabilityStatus(value);
      if (!canonical) return `Unknown status "${value}"`;
      value = canonical;
    }
    req.input(key, key === 'remarks' ? sql.NVarChar(sql.MAX) : sql.NVarChar(def.max), value || null);
    set.push(`${def.col} = @${key}`);
    audited[key] = value;
  }
  return { set, audited };
}

/** Permission check → validate → UPDATE → audit (best-effort) → Available clear. */
export async function patchVehicleAvailability(user: AuthUser, id: number, rawFields: Record<string, string>): Promise<PatchAvailabilityResult> {
  const denied = await deniedAvailabilityFields(user, rawFields);
  if (denied.length > 0) return { ok: false, status: 403, error: `No permission to edit: ${denied.join(', ')}` };

  const fields = Object.entries(rawFields).filter(([k]) => EDITABLE_FIELDS[k]);
  if (fields.length === 0) return { ok: false, status: 400, error: 'No editable fields' };

  const pool = await getPool();
  const req = pool.request().input('id', sql.Int, id);
  const built = buildSet(req, fields);
  if (typeof built === 'string') return { ok: false, status: 400, error: built };

  const result = await req.query(`
    UPDATE fc_vehicle_availability SET ${[...built.set, 'updated_at = GETDATE()'].join(', ')} WHERE id = @id;
    SELECT @@ROWCOUNT AS n;
  `);
  const n = (result.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;
  if (n === 0) return { ok: false, status: 404, error: 'Row not found' };

  logPatchAudit(user, 'vehicle-availability', 'fc_vehicle_availability', String(id), built.audited, AUDIT_FIELD_MAP)
    .catch((e) => console.error('[vehicle-availability PATCH] audit failed:', e));

  if (built.audited.status === 'Available') await clearReplacement(pool, id);
  return { ok: true, audited: built.audited };
}

/** The register row for a plate (spaces / case ignored), or null. */
export async function findAvailabilityRowId(plate: string): Promise<number | null> {
  const pool = await getPool();
  const r = await pool.request()
    .input('veh', sql.NVarChar(50), plate.replace(/\s+/g, '').toUpperCase())
    .query(`SELECT TOP 1 id FROM fc_vehicle_availability WHERE UPPER(REPLACE(vehicle_no, ' ', '')) = @veh ORDER BY id`);
  const id = (r.recordset as Array<{ id: number }> | undefined)?.[0]?.id;
  return typeof id === 'number' ? id : null;
}
