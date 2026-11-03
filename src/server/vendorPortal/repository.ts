// Vendor-scoped repository (spec §15 "IDOR / cross-vendor reads").
//
// RULE: every exported function takes `vendorId` — from the verified vendor
// session, never from the client — as its FIRST argument, and every SQL
// statement filters on it (`vendor_id = @vendorId`, or through
// `workshop_jobs.vendor_id`). Reads use the read pool; the lock runs on the
// caller's transaction. Split across files to stay under the size budget.
import { getReadPool, sql } from '@/lib/db';

export {
  listVendorJobs,
  getVendorKpis,
  PAGE_SIZE,
  MAX_PAGE,
  type VendorBucket,
  type VendorJobSummary,
} from './repository.jobs';
export {
  getVendorJob,
  type VendorJobDetail,
  type VendorTimelineEntry,
  type VendorTimelineKind,
} from './repository.detail';

export interface LockedQuotation {
  id: number;
  workshopJobId: string;
  vendorId: string;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  status: string;
  revision: number;
  subtotal: number;
  releasedBy: number | null;
}

/**
 * Lock one of this vendor's quotations for the rest of the caller's
 * transaction. Null when the id does not exist or belongs to another vendor —
 * on the quotation OR on its workshop job, so a vendor replaced on the job can
 * no longer act on it (callers answer 404, never 403). Only the quotation row
 * takes the UPDLOCK (lock order: lifecycle.lock.ts).
 */
export async function lockQuotationForVendor(
  tx: sql.Transaction,
  vendorId: string,
  quotationId: number,
): Promise<LockedQuotation | null> {
  const result = await tx
    .request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('id', sql.Int, quotationId)
    .query(`
      SELECT q.id, q.workshop_job_id, q.vendor_id, q.kind, q.status, q.revision, q.subtotal, q.released_by
      FROM quotations q WITH (UPDLOCK, HOLDLOCK)
      INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      WHERE q.id = @id AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId
    `);
  const r = (result.recordset as Record<string, unknown>[] | undefined)?.[0];
  if (!r || String(r.vendor_id) !== vendorId) return null;
  return {
    id: Number(r.id),
    workshopJobId: String(r.workshop_job_id),
    vendorId: String(r.vendor_id),
    kind: String(r.kind ?? '').toUpperCase() === 'SUPPLEMENTARY' ? 'SUPPLEMENTARY' : 'ORIGINAL',
    status: String(r.status),
    revision: Number(r.revision) || 0,
    subtotal: Number(r.subtotal) || 0,
    releasedBy: r.released_by == null ? null : Number(r.released_by),
  };
}

/**
 * Sum of this vendor's APPROVED quotation subtotals on the job (cumulative
 * routing, spec §6.3). Pass a fresh `request` from the caller's transaction to
 * read under its locks; it must not already carry `vendorId`/`jobId` inputs.
 */
export async function approvedSubtotalOnJob(
  vendorId: string,
  workshopJobId: string,
  request?: sql.Request,
): Promise<number> {
  const req = request ?? (await getReadPool()).request();
  const result = await req
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .query(`
      SELECT ISNULL(SUM(q.subtotal), 0) AS total
      FROM quotations q
      INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId
        AND wj.vendor_id = @vendorId AND q.status = 'APPROVED'
    `);
  const total = Number((result.recordset as Record<string, unknown>[] | undefined)?.[0]?.total);
  return Number.isFinite(total) ? Math.round(total * 100) / 100 : 0;
}

/** Last 20 distinct line descriptions this vendor used (line templates, §16). */
export async function recentLineDescriptions(vendorId: string): Promise<string[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      SELECT TOP 20 d.description
      FROM (
        SELECT LTRIM(RTRIM(qi.description)) AS description, MAX(qi.id) AS last_id
        FROM quotation_items qi
        INNER JOIN quotations q ON q.id = qi.quotation_id
        WHERE q.vendor_id = @vendorId AND LTRIM(RTRIM(ISNULL(qi.description, ''))) <> ''
        GROUP BY LTRIM(RTRIM(qi.description))
      ) d
      ORDER BY d.last_id DESC
    `);
  return ((result.recordset as Record<string, unknown>[]) ?? []).map((r) => String(r.description));
}
