// Real-database fixtures for the pre-open Playwright flow (plan Task 5.6).
// The dev DB (GBWH03V / GBCR_Platform) is SHARED WITH UAT, so:
//  - the rows created directly are E2E users only (mobile id / staff email
//    `e2e-poc-<run>-…@e2e.invalid`), vehicles `e2e-poc-<run>-veh<n>` with fresh
//    `E2E####X` plates, and one availability-register row for the test plate;
//  - vouchers, conditions, pre-open checks, actions, events, workshop jobs and
//    rental events are created by the real routes AS those users / on those plates;
//  - purge() deletes everything under a prefix in FK-safe order (pre-open rows
//    BEFORE the condition rows they reference) and is idempotent —
//    `tsx e2e/db/preopenCleanup.ts` re-runs it for every interrupted run.
// Nothing here connects at import time: every pool is opened inside a function.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../../src/lib/db';
import { signToken } from '../../src/lib/auth';
import { signMobileToken } from '../../src/lib/mobile-auth';
import type { Role } from '../../src/types/auth';
import { assertDevDatabase } from './fixtures';

export { assertDevDatabase };
export const POC_PREFIX = 'e2e-poc-';
const RESULTS = path.resolve(__dirname, '..', '..', 'test-results');
/** UPLOADS_ROOT of the E2E server (never public/uploads). */
export const PREOPEN_UPLOADS_ROOT = path.join(RESULTS, 'preopen-e2e-uploads');
/** PRIVATE_UPLOADS_ROOT of the E2E server: the QC Log PDFs land here. */
export const PREOPEN_PRIVATE_ROOT = path.join(RESULTS, 'preopen-e2e-private');
export const ENFORCEMENT_KEY = 'preopen.enforcement';

export const newRunId = (): string => randomBytes(3).toString('hex');
export const pocRunPrefix = (run: string): string => `${POC_PREFIX}${run}-`;

export interface FxMobileUser { id: string; email: string; fullName: string; token: string }
export interface FxStaffUser { id: number; email: string; fullName: string; roles: Role[]; token: string }
export interface SettingSnapshot { value: string; updatedBy: number | null; updatedAt: string | null }

/** The pre-open DDL is the user's step on dev; refuse to start without it. */
export async function assertPreopenSchema(): Promise<void> {
  const r = await (await getPool()).request().query(`
    SELECT CASE WHEN OBJECT_ID('fc_preopen_checks') IS NOT NULL AND OBJECT_ID('fc_preopen_actions') IS NOT NULL
      AND OBJECT_ID('fc_preopen_events') IS NOT NULL AND OBJECT_ID('fc_app_settings') IS NOT NULL THEN 1 ELSE 0 END AS ready`);
  if (Number(r.recordset[0]?.ready) !== 1) {
    throw new Error('Pre-open schema is not on this DB — apply scripts/add-preopen-qc.ts (and the permission seed) first');
  }
}

/** An active mobile user (role ccr) + a freshly minted mobile JWT for it. */
export async function createMobileUser(run: string): Promise<FxMobileUser> {
  const id = `${pocRunPrefix(run)}mu1`;
  const email = `${id}@e2e.invalid`;
  const fullName = `E2E CCR ${run}`;
  const hash = await bcrypt.hash(randomBytes(18).toString('base64url'), 10);
  await (await getPool()).request()
    .input('id', sql.NVarChar(100), id)
    .input('email', sql.NVarChar(255), email)
    .input('hash', sql.NVarChar(255), hash)
    .input('name', sql.NVarChar(255), fullName)
    .query(`INSERT INTO mobile_users (id, email, password_hash, full_name, role, active, created_at, updated_at)
            VALUES (@id, @email, @hash, @name, 'ccr', 1, GETDATE(), GETDATE())`);
  const token = await signMobileToken({
    id, email, passwordHash: hash, fullName, phone: null, role: 'ccr', active: true,
    lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(),
  });
  return { id, email, fullName, token };
}

/** An active staff user with these roles and a minted web session (the `fleetops_token` cookie value). */
export async function createStaffUser(run: string, key: string, roles: Role[], label: string): Promise<FxStaffUser> {
  const email = `${pocRunPrefix(run)}${key}@e2e.invalid`;
  const fullName = `E2E ${label} ${run}`;
  const hash = await bcrypt.hash(randomBytes(18).toString('base64url'), 10);
  const r = await (await getPool()).request()
    .input('email', sql.VarChar(255), email)
    .input('label', sql.NVarChar(100), label)
    .input('name', sql.NVarChar(100), fullName)
    .input('role', sql.VarChar(30), roles[0])
    .input('roles', sql.NVarChar(255), roles.join(','))
    .input('hash', sql.VarChar(255), hash)
    .query(`INSERT INTO users (email, first_name, last_name, full_name, role, roles, password_hash, status, must_change_password, created_at, updated_at)
            OUTPUT INSERTED.id
            VALUES (@email, 'E2E', @label, @name, @role, @roles, @hash, 'active', 0, GETDATE(), GETDATE())`);
  const id = Number(r.recordset[0]?.id);
  const token = await signToken({ userId: id, email, role: roles[0], roles, branchId: null, fullName });
  return { id, email, fullName, roles, token };
}

/** `n` plates no vehicle, voucher, condition, pre-open row or register row has ever used. */
export async function freePlates(n: number): Promise<string[]> {
  const pool = await getPool();
  const out: string[] = [];
  for (let i = 0; i < 60 && out.length < n; i += 1) {
    const plate = `E2E${String(Math.floor(Math.random() * 10_000)).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
    if (out.includes(plate)) continue;
    const r = await pool.request().input('p', sql.NVarChar(50), plate).query(`
      SELECT (SELECT COUNT(*) FROM vehicles WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_vehicle_conditions WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_vehicle_voucher_forms WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_preopen_checks WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_preopen_events WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_vehicle_availability WHERE UPPER(REPLACE(vehicle_no, ' ', '')) = @p) AS n`);
    if (Number(r.recordset[0]?.n) === 0) out.push(plate);
  }
  if (out.length < n) throw new Error('no free E2E plates');
  return out;
}

/** A `vehicles` row (the rental and workshop routes look the plate up there). */
export async function createVehicle(run: string, n: number, plate: string): Promise<void> {
  await (await getPool()).request()
    .input('id', sql.NVarChar(100), `${pocRunPrefix(run)}veh${n}`)
    .input('plate', sql.NVarChar(50), plate)
    .query(`INSERT INTO vehicles (id, vehicle_number, model, customer_name, created_at, updated_at)
            VALUES (@id, @plate, 'E2E Test Model', 'E2E Customer', GETDATE(), GETDATE())`);
}

/** The test plate on the availability register, so "Confirm status → Available" has a row to set. */
export async function createRegisterRow(plate: string): Promise<void> {
  await (await getPool()).request()
    .input('plate', sql.NVarChar(20), plate)
    .query(`INSERT INTO fc_vehicle_availability (source_tab, vehicle_no, make_model, status, remarks)
            VALUES ('AVAILABLE', @plate, 'E2E Test Model', 'Pending QC', 'E2E fixture — pre-open tests')`);
}

// ── preopen.enforcement: snapshot, set, restore ─────────────────────────

export async function readEnforcement(): Promise<SettingSnapshot | null> {
  const r = await (await getPool()).request().input('k', sql.NVarChar(100), ENFORCEMENT_KEY)
    .query('SELECT value, updated_by, CONVERT(NVARCHAR(40), updated_at, 126) AS updated_at FROM fc_app_settings WHERE setting_key = @k');
  const row = r.recordset[0] as { value: string; updated_by: number | null; updated_at: string | null } | undefined;
  return row ? { value: row.value, updatedBy: row.updated_by, updatedAt: row.updated_at } : null;
}

/** Same MERGE as setEnumSetting (src/server/appSettings.ts), written here so the spec imports no server module. */
export async function setEnforcement(mode: 'warn' | 'block', userId: number): Promise<void> {
  await (await getPool()).request()
    .input('k', sql.NVarChar(100), ENFORCEMENT_KEY)
    .input('v', sql.NVarChar(400), mode)
    .input('u', sql.Int, userId)
    .query(`MERGE fc_app_settings WITH (HOLDLOCK) AS t
            USING (SELECT @k AS setting_key) AS s ON t.setting_key = s.setting_key
            WHEN MATCHED THEN UPDATE SET value = @v, updated_by = @u, updated_at = GETDATE()
            WHEN NOT MATCHED THEN INSERT (setting_key, value, updated_by) VALUES (@k, @v, @u);`);
}

/** Put the setting back exactly as it was (or remove the row the run created). */
export async function restoreEnforcement(prior: SettingSnapshot | null): Promise<void> {
  const req = (await getPool()).request().input('k', sql.NVarChar(100), ENFORCEMENT_KEY);
  if (!prior) {
    await req.query('DELETE FROM fc_app_settings WHERE setting_key = @k');
    return;
  }
  await req
    .input('v', sql.NVarChar(400), prior.value)
    .input('u', sql.Int, prior.updatedBy)
    .input('at', sql.NVarChar(40), prior.updatedAt)
    .query(`UPDATE fc_app_settings SET value = @v, updated_by = @u,
              updated_at = COALESCE(CONVERT(DATETIME2, @at, 126), GETDATE()) WHERE setting_key = @k`);
}

// ── probes ───────────────────────────────────────────────────────────────

export interface CheckRow {
  id: string; ref: string; status: string; voucherId: number; qcPdfUrl: string | null;
  consumedByKind: string | null; consumedRef: string | null; lapsedAt: string | null;
}

const CHECK_COLUMNS = `id, ref, status, voucher_id AS voucherId, qc_pdf_url AS qcPdfUrl, consumed_by_kind AS consumedByKind,
  consumed_ref AS consumedRef, CONVERT(NVARCHAR(40), lapsed_at, 126) AS lapsedAt`;

export async function checkByVoucher(voucherId: number): Promise<CheckRow | null> {
  const r = await (await getPool()).request().input('v', sql.Int, voucherId)
    .query(`SELECT ${CHECK_COLUMNS} FROM fc_preopen_checks WHERE voucher_id = @v`);
  return (r.recordset[0] as CheckRow | undefined) ?? null;
}

export async function checkById(checkId: string): Promise<CheckRow | null> {
  const r = await (await getPool()).request().input('id', sql.NVarChar(100), checkId)
    .query(`SELECT ${CHECK_COLUMNS} FROM fc_preopen_checks WHERE id = @id`);
  return (r.recordset[0] as CheckRow | undefined) ?? null;
}

export async function eventKinds(plate: string): Promise<string[]> {
  const r = await (await getPool()).request().input('p', sql.NVarChar(50), plate)
    .query('SELECT kind FROM fc_preopen_events WHERE vehicle_number = @p ORDER BY id');
  return (r.recordset as { kind: string }[]).map((x) => x.kind);
}

export async function registerStatus(plate: string): Promise<string | null> {
  const r = await (await getPool()).request().input('p', sql.NVarChar(20), plate)
    .query(`SELECT TOP 1 status FROM fc_vehicle_availability WHERE UPPER(REPLACE(vehicle_no, ' ', '')) = @p ORDER BY id`);
  return (r.recordset[0] as { status: string | null } | undefined)?.status ?? null;
}

// ── purge ────────────────────────────────────────────────────────────────

const like = (prefix: string) => `${prefix.replace(/[[_%]/g, '[$&]')}%`;

/** Scope (prefix bound as @p): our users, vehicles + plates, vouchers, conditions, checks, workshop jobs. */
const SCOPE = `
  DECLARE @mu TABLE (id NVARCHAR(100));
  INSERT INTO @mu SELECT id FROM mobile_users WHERE id LIKE @p AND email LIKE @p + '@e2e.invalid';
  DECLARE @su TABLE (id INT, email NVARCHAR(255));
  INSERT INTO @su SELECT id, email FROM users WHERE email LIKE @p AND email LIKE '%@e2e.invalid';
  DECLARE @veh TABLE (id NVARCHAR(100), plate NVARCHAR(50));
  INSERT INTO @veh SELECT id, UPPER(REPLACE(vehicle_number, ' ', '')) FROM vehicles WHERE id LIKE @p AND vehicle_number LIKE 'E2E%';
  DECLARE @v TABLE (id INT);
  INSERT INTO @v SELECT id FROM fc_vehicle_voucher_forms WHERE created_by_mobile_user IN (SELECT id FROM @mu);
  DECLARE @c TABLE (id NVARCHAR(100));
  INSERT INTO @c SELECT id FROM fc_vehicle_conditions WHERE voucher_id IN (SELECT id FROM @v);
  DECLARE @chk TABLE (id NVARCHAR(100));
  INSERT INTO @chk SELECT id FROM fc_preopen_checks
    WHERE voucher_id IN (SELECT id FROM @v) OR vehicle_number IN (SELECT plate FROM @veh);
  DECLARE @wj TABLE (id NVARCHAR(100));
  INSERT INTO @wj SELECT id FROM workshop_jobs WHERE vehicle_id IN (SELECT id FROM @veh);
`;

const AUDIT_WHERE = `
  (record_table = 'fc_vehicle_conditions' AND record_id IN (SELECT id FROM @c))
  OR (record_table = 'fc_vehicle_voucher_forms' AND record_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @v))
  OR (record_table = 'workshop_jobs' AND record_id IN (SELECT id FROM @wj))
  OR user_email IN (SELECT 'mobile:' + id FROM @mu)
  OR user_email IN (SELECT email FROM @su)
  OR user_id IN (SELECT id FROM @su)`;

const EVENTS_WHERE = 'check_id IN (SELECT id FROM @chk) OR vehicle_number IN (SELECT plate FROM @veh)';

const COUNTS_SQL = `${SCOPE}
  SELECT
    (SELECT COUNT(*) FROM fc_preopen_events WHERE ${EVENTS_WHERE}) AS preopen_events,
    (SELECT COUNT(*) FROM fc_preopen_actions WHERE check_id IN (SELECT id FROM @chk)) AS preopen_actions,
    (SELECT COUNT(*) FROM @chk) AS preopen_checks,
    (SELECT COUNT(*) FROM fc_audit_log WHERE ${AUDIT_WHERE}) AS audit_rows,
    (SELECT COUNT(*) FROM fc_vehicle_condition_photos WHERE condition_id IN (SELECT id FROM @c)) AS photos,
    (SELECT COUNT(*) FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM @c)) AS marks,
    (SELECT COUNT(*) FROM @c) AS conditions,
    (SELECT COUNT(*) FROM @v) AS vouchers,
    (SELECT COUNT(*) FROM rental_events WHERE asset_id IN (SELECT id FROM @veh)) AS rental_events,
    (SELECT COUNT(*) FROM vehicle_events WHERE vehicle_id IN (SELECT id FROM @veh)) AS vehicle_events,
    (SELECT COUNT(*) FROM vehicle_statuses WHERE vehicle_id IN (SELECT id FROM @veh)) AS vehicle_statuses,
    (SELECT COUNT(*) FROM @wj) AS workshop_jobs,
    (SELECT COUNT(*) FROM fc_vehicle_availability WHERE UPPER(REPLACE(vehicle_no, ' ', '')) IN (SELECT plate FROM @veh)) AS register_rows,
    (SELECT COUNT(*) FROM @veh) AS vehicles,
    (SELECT COUNT(*) FROM @mu) AS mobile_users,
    (SELECT COUNT(*) FROM @su) AS staff_users;
`;

// Pre-open rows first: their FKs on voucher_id / condition_id would otherwise
// stop the condition and voucher deletes (plan Task 5.6).
const PURGE_SQL = `${SCOPE}
  SET XACT_ABORT ON;
  BEGIN TRAN;
  DELETE FROM fc_preopen_events WHERE ${EVENTS_WHERE};
  DELETE FROM fc_preopen_actions WHERE check_id IN (SELECT id FROM @chk);
  DELETE FROM fc_preopen_checks WHERE id IN (SELECT id FROM @chk);
  DELETE FROM fc_audit_log WHERE ${AUDIT_WHERE};
  DELETE FROM fc_vehicle_condition_photos WHERE condition_id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_conditions WHERE id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_voucher_forms WHERE id IN (SELECT id FROM @v);
  DELETE FROM mobile_devices WHERE mobile_user_id IN (SELECT id FROM @mu);
  DELETE FROM mobile_users WHERE id IN (SELECT id FROM @mu);
  DELETE FROM rental_events WHERE asset_id IN (SELECT id FROM @veh);
  DELETE FROM vehicle_events WHERE vehicle_id IN (SELECT id FROM @veh);
  DELETE FROM vehicle_statuses WHERE vehicle_id IN (SELECT id FROM @veh);
  DELETE FROM workshop_jobs WHERE id IN (SELECT id FROM @wj);
  DELETE FROM fc_vehicle_availability WHERE UPPER(REPLACE(vehicle_no, ' ', '')) IN (SELECT plate FROM @veh);
  DELETE FROM vehicles WHERE id IN (SELECT id FROM @veh);
  DELETE FROM users WHERE id IN (SELECT id FROM @su);
  COMMIT;
`;

export type Leftovers = Record<string, number>;

function assertPrefix(prefix: string): void {
  if (!prefix.startsWith(POC_PREFIX)) throw new Error(`purge prefix must start with ${POC_PREFIX}`);
}

export async function countPreopenRows(prefix: string): Promise<Leftovers> {
  assertPrefix(prefix);
  const r = await (await getPool()).request().input('p', sql.NVarChar(120), like(prefix)).query(COUNTS_SQL);
  const row = r.recordset[0] as Record<string, unknown>;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
}

/**
 * Delete everything under `prefix` (FK-safe, idempotent) and the E2E upload
 * folders; returns the counts afterwards (all zero). Audit rows are written
 * fire-and-forget after commit, so a straggler gets another pass.
 */
export async function purgePreopenRows(prefix: string): Promise<Leftovers> {
  assertPrefix(prefix);
  const pool = await getPool();
  let left: Leftovers = {};
  for (let pass = 0; pass < 3; pass += 1) {
    await pool.request().input('p', sql.NVarChar(120), like(prefix)).query(PURGE_SQL);
    left = await countPreopenRows(prefix);
    if (Object.values(left).every((n) => n === 0)) break;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  fs.rmSync(PREOPEN_UPLOADS_ROOT, { recursive: true, force: true });
  fs.rmSync(PREOPEN_PRIVATE_ROOT, { recursive: true, force: true });
  const nonZero = Object.entries(left).filter(([, n]) => n !== 0);
  if (nonZero.length) throw new Error(`pre-open purge left rows behind: ${JSON.stringify(left)}`);
  return left;
}
