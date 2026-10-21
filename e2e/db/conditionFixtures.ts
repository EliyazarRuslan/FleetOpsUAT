// Real-database fixtures for the vehicle-condition suite (plan Task 5.2) and
// the condition Playwright flow (Task 5.3). The dev DB (GBWH03V /
// GBCR_Platform) is SHARED WITH UAT, so:
//  - the only rows created directly are E2E mobile users (id `e2e-cond-<run>-…`,
//    email `e2e-cond-<run>-…@e2e.invalid`); vouchers, conditions, marks, photos
//    and audit rows are created by the real routes AS those users, so every
//    one of them hangs off an `e2e-cond-` mobile user;
//  - plates are fresh `E2E####X` values never seen in the condition tables;
//  - purge() deletes everything under a prefix in FK-safe order and is
//    idempotent — `tsx e2e/db/conditionCleanup.ts` re-runs it for every run.
// Uploaded files land under CONDITION_UPLOADS_ROOT (never public/uploads).
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../../src/lib/db';
import { assertDevDatabase } from './fixtures';

export { assertDevDatabase };
export const COND_PREFIX = 'e2e-cond-';
export const CONDITION_UPLOADS_ROOT = path.resolve(__dirname, '..', '..', 'test-results', 'condition-e2e-uploads');

export const newRunId = (): string => randomBytes(3).toString('hex');
export const condRunPrefix = (run: string) => `${COND_PREFIX}${run}-`;

export interface FxMobileUser { id: string; email: string; fullName: string; token: string }

let seq = 0;

/** An active mobile user (role ccr) + a freshly minted mobile JWT for it. */
export async function createMobileUser(run: string, label = 'CCR'): Promise<FxMobileUser> {
  seq += 1;
  const id = `${condRunPrefix(run)}mu${seq}`;
  const email = `${id}@e2e.invalid`;
  const fullName = `E2E ${label} ${run}`;
  const hash = await bcrypt.hash(randomBytes(18).toString('base64url'), 10);
  await (await getPool()).request()
    .input('id', sql.NVarChar(100), id)
    .input('email', sql.NVarChar(255), email)
    .input('hash', sql.NVarChar(255), hash)
    .input('name', sql.NVarChar(255), fullName)
    .query(`INSERT INTO mobile_users (id, email, password_hash, full_name, role, active, created_at, updated_at)
            VALUES (@id, @email, @hash, @name, 'ccr', 1, GETDATE(), GETDATE())`);
  const { signMobileToken } = await import('../../src/lib/mobile-auth');
  const token = await signMobileToken({
    id, email, passwordHash: hash, fullName, phone: null, role: 'ccr', active: true,
    lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(),
  });
  return { id, email, fullName, token };
}

/** A plate no voucher or condition row has ever used. */
export async function freePlate(): Promise<string> {
  const pool = await getPool();
  for (let i = 0; i < 30; i += 1) {
    const plate = `E2E${String(Math.floor(Math.random() * 10_000)).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
    const r = await pool.request().input('p', sql.NVarChar(50), plate).query(`
      SELECT (SELECT COUNT(*) FROM fc_vehicle_conditions WHERE vehicle_number = @p)
           + (SELECT COUNT(*) FROM fc_vehicle_voucher_forms WHERE vehicle_number = @p) AS n`);
    if (Number(r.recordset[0]?.n) === 0) return plate;
  }
  throw new Error('no free E2E plate');
}

// ── purge ────────────────────────────────────────────────────────────────

const like = (prefix: string) => `${prefix.replace(/[[_%]/g, '[$&]')}%`;

/** Scope: our mobile users → their vouchers → those vouchers' conditions (prefix bound as @p). */
const SCOPE = `
  DECLARE @mu TABLE (id NVARCHAR(100));
  INSERT INTO @mu SELECT id FROM mobile_users WHERE id LIKE @p AND email LIKE @p + '@e2e.invalid';
  DECLARE @v TABLE (id INT);
  INSERT INTO @v SELECT id FROM fc_vehicle_voucher_forms WHERE created_by_mobile_user IN (SELECT id FROM @mu);
  DECLARE @c TABLE (id NVARCHAR(100));
  INSERT INTO @c SELECT id FROM fc_vehicle_conditions WHERE voucher_id IN (SELECT id FROM @v);
`;

const AUDIT_WHERE = `
  (record_table = 'fc_vehicle_conditions' AND record_id IN (SELECT id FROM @c))
  OR (record_table = 'fc_vehicle_voucher_forms' AND record_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @v))
  OR user_email IN (SELECT 'mobile:' + id FROM @mu)`;

const COUNTS_SQL = `${SCOPE}
  SELECT
    (SELECT COUNT(*) FROM fc_audit_log WHERE ${AUDIT_WHERE}) AS audit_rows,
    (SELECT COUNT(*) FROM fc_vehicle_condition_photos WHERE condition_id IN (SELECT id FROM @c)) AS photos,
    (SELECT COUNT(*) FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM @c)) AS marks,
    (SELECT COUNT(*) FROM @c) AS conditions,
    (SELECT COUNT(*) FROM @v) AS vouchers,
    (SELECT COUNT(*) FROM @mu) AS mobile_users;
`;

const PURGE_SQL = `${SCOPE}
  SET XACT_ABORT ON;
  BEGIN TRAN;
  DELETE FROM fc_audit_log WHERE ${AUDIT_WHERE};
  DELETE FROM fc_vehicle_condition_photos WHERE condition_id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_conditions WHERE id IN (SELECT id FROM @c);
  DELETE FROM fc_vehicle_voucher_forms WHERE id IN (SELECT id FROM @v);
  DELETE FROM mobile_devices WHERE mobile_user_id IN (SELECT id FROM @mu);
  DELETE FROM mobile_users WHERE id IN (SELECT id FROM @mu);
  COMMIT;
`;

export type Leftovers = Record<string, number>;

function assertPrefix(prefix: string): void {
  if (!prefix.startsWith(COND_PREFIX)) throw new Error(`purge prefix must start with ${COND_PREFIX}`);
}

export async function countConditionRows(prefix: string): Promise<Leftovers> {
  assertPrefix(prefix);
  const r = await (await getPool()).request().input('p', sql.NVarChar(120), like(prefix)).query(COUNTS_SQL);
  const row = r.recordset[0] as Record<string, unknown>;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
}

/**
 * Delete everything under `prefix` (FK-safe, idempotent) and the E2E uploads
 * folder; returns the counts afterwards (all zero). Audit rows are written
 * fire-and-forget after commit, so a straggler gets one more pass.
 */
export async function purgeConditionRows(prefix: string, opts: { removeUploads?: boolean } = {}): Promise<Leftovers> {
  assertPrefix(prefix);
  const pool = await getPool();
  let left: Leftovers = {};
  for (let pass = 0; pass < 3; pass += 1) {
    await pool.request().input('p', sql.NVarChar(120), like(prefix)).query(PURGE_SQL);
    left = await countConditionRows(prefix);
    if (Object.values(left).every((n) => n === 0)) break;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  if (opts.removeUploads !== false) fs.rmSync(CONDITION_UPLOADS_ROOT, { recursive: true, force: true });
  const nonZero = Object.entries(left).filter(([, n]) => n !== 0);
  if (nonZero.length) throw new Error(`condition purge left rows behind: ${JSON.stringify(left)}`);
  return left;
}
