/**
 * Workshop quotation portal — token mint + verify + totals.
 *
 * Reuses the runner-token table (`fc_runner_tokens`) with job_type='QUOTATION'
 * and job_id = workshop job id, so external workshops can submit a quotation
 * via a login-less link (/q/<token>). 7-day expiry (quotes turn around slower
 * than the 48h runner links).
 */
import crypto from 'node:crypto';
import { getPool, sql } from '@/lib/db';

const GST_RATE = 0.09; // Singapore GST

export interface PortalLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface QuotationTotals {
  items: Array<PortalLineItem & { totalPrice: number; itemType: string }>;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
}

/** Compute line totals + 9% GST in integer cents (no float drift). */
export function computeQuotationTotals(raw: PortalLineItem[]): QuotationTotals {
  const lineCents = raw.map((i) => Math.round(i.quantity * i.unitPrice * 100));
  const items = raw.map((i, idx) => ({
    itemType: 'OTHER',
    description: i.description,
    quantity: i.quantity,
    unitPrice: Math.round(i.unitPrice * 100) / 100,
    totalPrice: lineCents[idx] / 100,
  }));
  const subtotalCents = lineCents.reduce((s, c) => s + c, 0);
  const taxCents = Math.round(subtotalCents * GST_RATE);
  return {
    items,
    subtotal: subtotalCents / 100,
    taxAmount: taxCents / 100,
    totalAmount: (subtotalCents + taxCents) / 100,
  };
}

export function resolveBaseUrl(): string {
  // The workshop portal is the only PUBLIC surface, served via the DMZ reverse
  // proxy under its own hostname (PORTAL_PUBLIC_URL, e.g.
  // https://quote.goldbell.com.sg). Falls back to the internal app URL so dev
  // still works. Keep this distinct from runner links (NEXT_PUBLIC_APP_URL),
  // which stay on the internal/VPN host.
  const envUrl = process.env.PORTAL_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl && envUrl.trim().length > 0) return envUrl.replace(/\/+$/u, '');
  return 'https://fleetopsuat.goldbell.com.sg:4010';
}

/** Mint a QUOTATION token for a workshop job. Returns the token + public URL. */
export async function mintQuotationToken(
  workshopJobId: string,
  createdByUserId: number,
): Promise<{ token: string; url: string; jobRef: string }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const jobRef = `WQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const pool = await getPool();
  await pool
    .request()
    .input('token', sql.VarChar(100), token)
    .input('job_id', sql.NVarChar(100), workshopJobId)
    .input('created_by', sql.Int, createdByUserId)
    .input('job_ref', sql.VarChar(20), jobRef)
    .query(`
      INSERT INTO fc_runner_tokens (
        token, job_id, job_type, pin_hash, created_by, job_ref,
        created_at, expires_at, submissions
      )
      VALUES (
        @token, @job_id, 'QUOTATION', NULL, @created_by, @job_ref,
        SYSUTCDATETIME(), DATEADD(DAY, 7, SYSUTCDATETIME()), 0
      )
    `);
  return { token, url: `${resolveBaseUrl()}/q/${token}`, jobRef };
}

export interface VerifiedQuotationToken {
  workshopJobId: string;
  createdBy: number;
}

/** Verify a QUOTATION token is live (exists, not revoked, not expired). */
export async function verifyQuotationToken(token: string): Promise<VerifiedQuotationToken | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('token', sql.VarChar(100), token)
    .query(`
      SELECT job_id, created_by
      FROM fc_runner_tokens
      WHERE token = @token
        AND job_type = 'QUOTATION'
        AND revoked_at IS NULL
        AND expires_at > SYSUTCDATETIME()
    `);
  const row = r.recordset[0];
  if (!row) return null;
  return { workshopJobId: row.job_id, createdBy: row.created_by };
}

/** Bump the submission counter after a successful portal submit. */
export async function incrementTokenSubmissions(token: string): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('token', sql.VarChar(100), token)
    .query('UPDATE fc_runner_tokens SET submissions = submissions + 1 WHERE token = @token');
}
