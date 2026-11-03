// Staff-side helpers for managing vendor portal users from Settings (spec §15).
// Lookups use the read pool; every value is bound as a parameter.
import { randomBytes } from 'node:crypto';
import { getReadPool, sql } from '@/lib/db';
import { passwordProblems } from '@/lib/vendorPortal/password';

export interface WorkshopVendor {
  id: string;
  name: string;
}

export interface OwnedVendorUser {
  id: string;
  username: string;
  displayName: string;
}

const MAX_TEMP_PASSWORD_ATTEMPTS = 20;

/**
 * 16-character URL-safe temp password (96 bits of entropy) that passes the
 * vendor password policy for this username. Never logged; returned once.
 */
export function generateTempPassword(username: string): string {
  for (let i = 0; i < MAX_TEMP_PASSWORD_ATTEMPTS; i++) {
    const candidate = randomBytes(12).toString('base64url');
    if (passwordProblems(candidate, username).length === 0) return candidate;
  }
  throw new Error('Could not generate a temporary password');
}

/** The vendor, only when it exists, is active and is a WORKSHOP vendor. */
export async function findActiveWorkshopVendor(vendorId: string): Promise<WorkshopVendor | null> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('id', sql.NVarChar(100), vendorId)
    .query<{ id: string; name: string }>(
      `SELECT id, name FROM fc_vendors WHERE id = @id AND active = 1 AND vendor_type = 'WORKSHOP'`,
    );
  return r.recordset[0] ?? null;
}

/** The vendor user, only when it belongs to the given vendor. */
export async function findVendorUserOfVendor(userId: string, vendorId: string): Promise<OwnedVendorUser | null> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('id', sql.NVarChar(100), userId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query<{ id: string; username: string; display_name: string }>(
      `SELECT id, username, display_name FROM fc_vendor_users WHERE id = @id AND vendor_id = @vendorId`,
    );
  const row = r.recordset[0];
  return row ? { id: row.id, username: row.username, displayName: row.display_name } : null;
}
