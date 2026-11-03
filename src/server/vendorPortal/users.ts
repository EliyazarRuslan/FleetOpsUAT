// Vendor portal user store (spec 2026-10-19 §5, §15). Every value is bound as a
// parameter; writes go through the write pool. Password hashes never leave this
// module except via findVendorUserForLogin, which the login route compares and
// discards. Times are SGT wall time (GETDATE()), matching the project convention.
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getPool, getReadPool, sql } from '@/lib/db';
import { passwordProblems } from '@/lib/vendorPortal/password';

type Executor = { request: () => sql.Request };

export interface VendorSessionUser {
  id: string;
  vendorId: string;
  username: string;
  displayName: string;
  credentialVersion: number;
  active: boolean;
  mustChangePassword: boolean;
}

export interface VendorLoginUser extends VendorSessionUser {
  passwordHash: string;
  lockedUntil: Date | null;
}

export interface VendorUserListItem {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

export const LOCK_AFTER_FAILS = 5;
export const LOCK_MINUTES = 15;
const BCRYPT_COST = 12;

/**
 * bcrypt (cost 12) of a random string nobody knows. The login route compares
 * against it when the username is unknown, so response timing does not reveal
 * which usernames exist.
 */
export const DUMMY_HASH = '$2b$12$SyrbYtKdSLlx0WxiwD/kH.ep.ioJqtZFKK9KW2EQomhRZh4nS.jvm';

export class VendorUserError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409) {
    super(message);
    this.name = 'VendorUserError';
  }
}

export function normaliseUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

const SESSION_COLUMNS = `id, vendor_id, username, display_name, credential_version, active, must_change_password`;

type SessionRow = {
  id: string; vendor_id: string; username: string; display_name: string;
  credential_version: number; active: boolean | number; must_change_password: boolean | number;
};

function toSessionUser(r: SessionRow): VendorSessionUser {
  return {
    id: r.id,
    vendorId: r.vendor_id,
    username: r.username,
    displayName: r.display_name,
    credentialVersion: Number(r.credential_version),
    active: Boolean(r.active),
    mustChangePassword: Boolean(r.must_change_password),
  };
}

const toIso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

export async function findVendorUserForSession(executor: Executor, id: string): Promise<VendorSessionUser | null> {
  const r = await executor.request()
    .input('id', sql.NVarChar(100), id)
    .query<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM fc_vendor_users WHERE id = @id`);
  const row = r.recordset[0];
  return row ? toSessionUser(row) : null;
}

export async function findVendorUserForLogin(executor: Executor, username: string): Promise<VendorLoginUser | null> {
  const r = await executor.request()
    .input('username', sql.NVarChar(150), normaliseUsername(username))
    .query<SessionRow & { password_hash: string; locked_until: Date | null }>(
      `SELECT ${SESSION_COLUMNS}, password_hash, locked_until FROM fc_vendor_users WHERE username = @username`,
    );
  const row = r.recordset[0];
  if (!row) return null;
  return { ...toSessionUser(row), passwordHash: row.password_hash, lockedUntil: row.locked_until ?? null };
}

/**
 * Counts a failed password attempt in one atomic UPDATE (every RHS reads the
 * pre-update row):
 *  1. Currently locked (locked_until > now): no-op — the WHERE excludes the row,
 *     so attempts during a lock cannot extend it (no lockout-DoS ratchet).
 *  2. A previous lock has expired: the counter restarts at 1 and the lock clears,
 *     so one wrong guess after expiry does not immediately re-lock.
 *  3. Otherwise: increment, and lock for LOCK_MINUTES on reaching LOCK_AFTER_FAILS.
 */
export async function recordLoginFailure(executor: Executor, id: string): Promise<void> {
  await executor.request()
    .input('id', sql.NVarChar(100), id)
    .input('limit', sql.Int, LOCK_AFTER_FAILS)
    .input('mins', sql.Int, LOCK_MINUTES)
    .query(`UPDATE fc_vendor_users SET
      failed_logins = CASE WHEN locked_until IS NOT NULL AND locked_until <= GETDATE() THEN 1 ELSE failed_logins + 1 END,
      locked_until = CASE
        WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= GETDATE() THEN 1 ELSE failed_logins + 1 END) >= @limit
        THEN DATEADD(MINUTE, @mins, GETDATE()) ELSE NULL END,
      updated_at = GETDATE()
      WHERE id = @id AND (locked_until IS NULL OR locked_until <= GETDATE())`);
}

export async function recordLoginSuccess(executor: Executor, id: string): Promise<void> {
  await executor.request()
    .input('id', sql.NVarChar(100), id)
    .query(`UPDATE fc_vendor_users SET failed_logins = 0, locked_until = NULL,
      last_login_at = GETDATE(), updated_at = GETDATE() WHERE id = @id`);
}

function assertPassword(password: string, username: string): void {
  const problems = passwordProblems(password, username);
  if (problems.length > 0) throw new VendorUserError(`Password: ${problems.join('; ')}`, 400);
}

const isUniqueViolation = (err: unknown): boolean => {
  const n = (err as { number?: number } | null)?.number;
  return n === 2627 || n === 2601;
};

export async function createVendorUser(input: {
  vendorId: string; username: string; displayName: string; email: string | null; tempPassword: string; createdBy: number;
}): Promise<{ id: string }> {
  const username = normaliseUsername(input.username);
  const displayName = input.displayName.trim();
  if (!username || !input.vendorId || !displayName) {
    throw new VendorUserError('Vendor, username and display name are required', 400);
  }
  assertPassword(input.tempPassword, username);
  const pool = await getPool();
  const existing = await pool.request()
    .input('username', sql.NVarChar(150), username)
    .query<{ id: string }>(`SELECT id FROM fc_vendor_users WHERE username = @username`);
  if (existing.recordset.length > 0) throw new VendorUserError('Username already exists', 409);

  const id = randomUUID();
  const hash = await bcrypt.hash(input.tempPassword, BCRYPT_COST);
  try {
    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('vendorId', sql.NVarChar(100), input.vendorId)
      .input('username', sql.NVarChar(150), username)
      .input('displayName', sql.NVarChar(200), displayName)
      .input('email', sql.NVarChar(255), input.email?.trim() || null)
      .input('hash', sql.NVarChar(200), hash)
      .input('createdBy', sql.Int, input.createdBy)
      .query(`INSERT INTO fc_vendor_users
        (id, vendor_id, username, display_name, email, password_hash, must_change_password, created_by, created_at, updated_at)
        VALUES (@id, @vendorId, @username, @displayName, @email, @hash, 1, @createdBy, GETDATE(), GETDATE())`);
  } catch (err) {
    // Lost a race with a concurrent create of the same username.
    if (isUniqueViolation(err)) throw new VendorUserError('Username already exists', 409);
    throw err;
  }
  return { id };
}

async function usernameFor(pool: Executor, id: string): Promise<string> {
  const r = await pool.request()
    .input('id', sql.NVarChar(100), id)
    .query<{ username: string }>(`SELECT username FROM fc_vendor_users WHERE id = @id`);
  const row = r.recordset[0];
  if (!row) throw new VendorUserError('Vendor user not found', 404);
  return row.username;
}

function assertUpdated(result: { rowsAffected?: number[] }): void {
  if ((result.rowsAffected?.[0] ?? 0) === 0) throw new VendorUserError('Vendor user not found', 404);
}

/** Admin reset: new temp password, forced change, all sessions revoked, lock cleared. */
export async function resetVendorPassword(id: string, tempPassword: string): Promise<void> {
  const pool = await getPool();
  assertPassword(tempPassword, await usernameFor(pool, id));
  const hash = await bcrypt.hash(tempPassword, BCRYPT_COST);
  const r = await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('hash', sql.NVarChar(200), hash)
    .query(`UPDATE fc_vendor_users SET password_hash = @hash, must_change_password = 1,
      credential_version = credential_version + 1, failed_logins = 0, locked_until = NULL,
      updated_at = GETDATE() WHERE id = @id`);
  assertUpdated(r);
}

/**
 * Vendor's own change: clears the forced-change flag and revokes other sessions.
 * The caller must verify the current password and re-issue its own token
 * (credential_version changes, so the old cookie stops working).
 */
export async function changeOwnPassword(id: string, newPassword: string): Promise<void> {
  const pool = await getPool();
  assertPassword(newPassword, await usernameFor(pool, id));
  const hash = await bcrypt.hash(newPassword, BCRYPT_COST);
  const r = await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('hash', sql.NVarChar(200), hash)
    .query(`UPDATE fc_vendor_users SET password_hash = @hash, must_change_password = 0,
      credential_version = credential_version + 1, updated_at = GETDATE() WHERE id = @id`);
  assertUpdated(r);
}

/**
 * Deactivation bumps credential_version so live sessions die on their next request.
 * Reactivation clears any lockout so the vendor starts from a clean slate.
 */
export async function setVendorUserActive(id: string, active: boolean): Promise<void> {
  const pool = await getPool();
  const r = await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('active', sql.Bit, active ? 1 : 0)
    .query(`UPDATE fc_vendor_users SET active = @active,
      credential_version = CASE WHEN @active = 0 THEN credential_version + 1 ELSE credential_version END,
      failed_logins = CASE WHEN @active = 1 THEN 0 ELSE failed_logins END,
      locked_until = CASE WHEN @active = 1 THEN NULL ELSE locked_until END,
      updated_at = GETDATE() WHERE id = @id`);
  assertUpdated(r);
}

export async function listVendorUsers(vendorId: string): Promise<VendorUserListItem[]> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query<{
      id: string; username: string; display_name: string; email: string | null; active: boolean | number;
      must_change_password: boolean | number; last_login_at: Date | null; locked_until: Date | null;
    }>(`SELECT id, username, display_name, email, active, must_change_password, last_login_at, locked_until
        FROM fc_vendor_users WHERE vendor_id = @vendorId ORDER BY username`);
  return r.recordset.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email ?? null,
    active: Boolean(row.active),
    mustChangePassword: Boolean(row.must_change_password),
    lastLoginAt: toIso(row.last_login_at),
    lockedUntil: toIso(row.locked_until),
  }));
}

/** Display name of the vendor company a vendor user belongs to (read pool). */
export async function getVendorName(vendorId: string): Promise<string | null> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query<{ name: string }>(`SELECT name FROM fc_vendors WHERE id = @vendorId`);
  return r.recordset[0]?.name ?? null;
}
