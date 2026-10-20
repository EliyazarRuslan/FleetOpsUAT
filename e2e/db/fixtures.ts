// Real-database fixtures for the vendor-portal concurrency suite and the
// Playwright flow. The dev DB (GBWH03V / GBCR_Platform) is SHARED WITH UAT, so:
//  - every row created here carries the `e2e-vp-<run>-` id prefix (vendor names
//    "E2E VP <run> …", plates "E2E####X"); nothing else is ever written or deleted;
//  - staff users are never created — the initiator/approver is looked up read-only;
//  - purge() removes everything under a prefix in FK-safe order and is
//    idempotent, so an interrupted run is cleaned by `tsx e2e/db/cleanup.ts`.
import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../../src/lib/db';

export const ID_PREFIX = 'e2e-vp-';
export const NAME_PREFIX = 'E2E VP ';

/** The DB this suite may touch. Anything else (PROD: CRMDB01V) is refused. */
export function assertDevDatabase(): void {
  const server = (process.env.DB_SERVER ?? '').toUpperCase();
  if (!server.startsWith('GBWH03V') || /CRMDB01V/i.test(server)) {
    throw new Error(`Refusing to run vendor-portal DB fixtures against ${server || '(unset)'} — dev GBWH03V only`);
  }
}

export const newRunId = (): string => randomBytes(3).toString('hex');

/** An existing super_admin staff user (read-only lookup; never created or changed). */
export async function lookupStaffUserId(): Promise<number> {
  const pool = await getPool();
  const r = await pool.request().query(`
    SELECT TOP 1 id FROM users
    WHERE role = 'super_admin' AND email = 'admin@fleetops.local'
    ORDER BY id`);
  const id = Number(r.recordset[0]?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('No staff user admin@fleetops.local to act as initiator');
  return id;
}

export interface FxVendor { vendorId: string; name: string; vendorUserId: string; username: string; password: string }
export interface FxJob { vehicleId: string; plate: string; detailingJobId: string }
export interface FxReleased extends FxJob { workshopJobId: string; quotationId: number }

let seq = 0;
const nextSeq = () => (seq += 1);

export async function createVendor(run: string, label = 'Motor', opts: { password?: string } = {}): Promise<FxVendor> {
  const pool = await getPool();
  const n = nextSeq();
  const vendorId = `${ID_PREFIX}${run}-v${n}`;
  const name = `${NAME_PREFIX}${run} ${label} ${n}`;
  const username = `${ID_PREFIX}${run}-u${n}@e2e.invalid`;
  const password = opts.password ?? `Temp-${randomBytes(9).toString('base64url')}`;
  const vendorUserId = `${ID_PREFIX}${run}-vu${n}-${randomUUID().slice(0, 8)}`;
  await pool.request()
    .input('id', sql.NVarChar(100), vendorId)
    .input('name', sql.NVarChar(200), name)
    .query(`INSERT INTO fc_vendors (id, vendor_type, name, active, created_at, updated_at)
            VALUES (@id, 'WORKSHOP', @name, 1, GETDATE(), GETDATE())`);
  await pool.request()
    .input('id', sql.NVarChar(100), vendorUserId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('username', sql.NVarChar(150), username)
    .input('display', sql.NVarChar(200), `${name} User`)
    .input('hash', sql.NVarChar(200), await bcrypt.hash(password, 10))
    .query(`INSERT INTO fc_vendor_users (id, vendor_id, username, display_name, password_hash, must_change_password, created_at, updated_at)
            VALUES (@id, @vendorId, @username, @display, @hash, 1, GETDATE(), GETDATE())`);
  return { vendorId, name, vendorUserId, username, password };
}

async function freePlate(): Promise<string> {
  const pool = await getPool();
  for (let i = 0; i < 20; i += 1) {
    const plate = `E2E${String(Math.floor(Math.random() * 10_000)).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
    const r = await pool.request().input('p', sql.NVarChar(50), plate)
      .query('SELECT COUNT(*) AS n FROM vehicles WHERE vehicle_number = @p');
    if (Number(r.recordset[0]?.n) === 0) return plate;
  }
  throw new Error('no free E2E plate');
}

/** A vehicle + a WORKSHOP planner job pointing at the vendor (not yet released). */
export async function createJob(run: string, vendor: FxVendor): Promise<FxJob> {
  const pool = await getPool();
  const n = nextSeq();
  const plate = await freePlate();
  const vehicleId = `${ID_PREFIX}${run}-veh${n}`;
  const detailingJobId = `${ID_PREFIX}${run}-dj${n}`;
  await pool.request()
    .input('id', sql.NVarChar(100), vehicleId)
    .input('plate', sql.NVarChar(50), plate)
    .query(`INSERT INTO vehicles (id, vehicle_number, model, customer_name, created_at, updated_at)
            VALUES (@id, @plate, 'E2E Test Model', 'E2E Customer', GETDATE(), GETDATE())`);
  await pool.request()
    .input('id', sql.NVarChar(100), detailingJobId)
    .input('plate', sql.NVarChar(50), plate)
    .input('ws', sql.NVarChar(200), vendor.name)
    .query(`INSERT INTO fc_detailing_jobs (id, job_date, time_slot, vehicle_number, vehicle_model, company,
              send_to_workshop, remarks, status, created_at, updated_at)
            VALUES (@id, CAST(GETDATE() AS DATE), '0930', @plate, 'E2E Test Model', 'E2E Customer',
              @ws, 'E2E fixture — vendor portal tests', 'WORKSHOP', GETDATE(), GETDATE())`);
  return { vehicleId, plate, detailingJobId };
}

/** createJob + releaseToVendor → AWAITING_VENDOR ORIGINAL quotation. */
export async function createReleasedJob(run: string, vendor: FxVendor, staffUserId: number): Promise<FxReleased> {
  const job = await createJob(run, vendor);
  const { releaseToVendor } = await import('../../src/server/vendorPortal/release');
  const res = await releaseToVendor({ detailingJobId: job.detailingJobId, workshopName: vendor.name, releasedBy: staffUserId });
  if (res.kind !== 'RELEASED') throw new Error(`release failed: ${JSON.stringify(res)}`);
  const pool = await getPool();
  const r = await pool.request().input('q', sql.Int, res.quotationId)
    .query('SELECT workshop_job_id FROM quotations WHERE id = @q');
  return { ...job, workshopJobId: String(r.recordset[0].workshop_job_id), quotationId: res.quotationId };
}

// ── purge ────────────────────────────────────────────────────────────────

const like = (prefix: string) => `${prefix.replace(/[[_%]/g, '[$&]')}%`;

/**
 * The scope of a prefix as SQL sub-selects (prefix bound as @p). Vehicles and
 * planner jobs are matched by our id prefix; workshop jobs by our vehicles;
 * quotations by our workshop jobs or our vendors.
 */
const SCOPE = `
  DECLARE @veh TABLE (id NVARCHAR(100));
  INSERT INTO @veh SELECT id FROM vehicles WHERE id LIKE @p AND vehicle_number LIKE 'E2E%';
  DECLARE @wj TABLE (id NVARCHAR(100));
  INSERT INTO @wj SELECT id FROM workshop_jobs WHERE vehicle_id IN (SELECT id FROM @veh) OR vendor_id LIKE @p;
  DECLARE @q TABLE (id INT);
  INSERT INTO @q SELECT id FROM quotations WHERE workshop_job_id IN (SELECT id FROM @wj) OR vendor_id LIKE @p;
  DECLARE @vu TABLE (id NVARCHAR(100));
  INSERT INTO @vu SELECT id FROM fc_vendor_users WHERE id LIKE @p OR vendor_id LIKE @p;
`;

const COUNTS_SQL = `${SCOPE}
  SELECT
    (SELECT COUNT(*) FROM fc_workflow_instances WHERE object_type = 'QUOTATION' AND object_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @q)) AS workflow_instances,
    (SELECT COUNT(*) FROM quotation_revisions WHERE quotation_id IN (SELECT id FROM @q)) AS quotation_revisions,
    (SELECT COUNT(*) FROM quotation_items WHERE quotation_id IN (SELECT id FROM @q)) AS quotation_items,
    (SELECT COUNT(*) FROM @q) AS quotations,
    (SELECT COUNT(*) FROM @wj) AS workshop_jobs,
    (SELECT COUNT(*) FROM fc_detailing_jobs WHERE id LIKE @p) AS detailing_jobs,
    (SELECT COUNT(*) FROM @veh) AS vehicles,
    (SELECT COUNT(*) FROM @vu) AS vendor_users,
    (SELECT COUNT(*) FROM fc_vendors WHERE id LIKE @p) AS vendors,
    (SELECT COUNT(*) FROM fc_audit_log WHERE (record_table = 'fc_vendor_users' AND record_id LIKE @p)
        OR (record_table = 'quotations' AND module = 'workshop' AND record_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @q))) AS audit_rows;
`;

const PURGE_SQL = `${SCOPE}
  SET XACT_ABORT ON;
  BEGIN TRAN;
  DELETE FROM fc_audit_log WHERE (record_table = 'fc_vendor_users' AND record_id LIKE @p)
     OR (record_table = 'quotations' AND module = 'workshop' AND record_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @q));
  DELETE FROM fc_workflow_actions WHERE instance_id IN (
    SELECT id FROM fc_workflow_instances WHERE object_type = 'QUOTATION' AND object_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @q));
  DELETE FROM fc_workflow_instances WHERE object_type = 'QUOTATION' AND object_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @q);
  DELETE FROM quotation_revisions WHERE quotation_id IN (SELECT id FROM @q);
  DELETE FROM quotation_items WHERE quotation_id IN (SELECT id FROM @q);
  DELETE FROM quotations WHERE id IN (SELECT id FROM @q);
  DELETE FROM workshop_jobs WHERE id IN (SELECT id FROM @wj);
  DELETE FROM fc_detailing_jobs WHERE id LIKE @p;
  DELETE FROM vehicles WHERE id IN (SELECT id FROM @veh);
  DELETE FROM fc_vendor_users WHERE id IN (SELECT id FROM @vu);
  DELETE FROM fc_vendors WHERE id LIKE @p;
  COMMIT;
`;

export type Leftovers = Record<string, number>;

function assertPrefix(prefix: string): void {
  if (!prefix.startsWith(ID_PREFIX)) throw new Error(`purge prefix must start with ${ID_PREFIX}`);
}

export async function countRows(prefix: string): Promise<Leftovers> {
  assertPrefix(prefix);
  const r = await (await getPool()).request().input('p', sql.NVarChar(120), like(prefix)).query(COUNTS_SQL);
  const row = r.recordset[0] as Record<string, unknown>;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
}

/** Delete everything under `prefix` (FK-safe, idempotent); returns the counts afterwards (all zero). */
export async function purge(prefix: string): Promise<Leftovers> {
  assertPrefix(prefix);
  await (await getPool()).request().input('p', sql.NVarChar(120), like(prefix)).query(PURGE_SQL);
  const left = await countRows(prefix);
  const nonZero = Object.entries(left).filter(([, n]) => n !== 0);
  if (nonZero.length) throw new Error(`purge left rows behind: ${JSON.stringify(left)}`);
  return left;
}

export const runPrefix = (run: string) => `${ID_PREFIX}${run}-`;
