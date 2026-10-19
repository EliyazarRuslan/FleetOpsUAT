// Vendor-scoped job list + home KPIs (spec §9, §15 "IDOR"). Every statement
// filters on `wj.vendor_id = @vendorId` AND scopes the quotation lookups to
// `q.vendor_id = @vendorId`; the vendor id only ever comes from the verified
// session via the mandatory first argument.
import { getReadPool, sql } from '@/lib/db';
import { vendorStatusLabel } from '@/lib/vendorPortal/quotationState';

export type VendorBucket = 'ACTION' | 'PENDING' | 'AUTHORISED' | 'HISTORY';

export interface VendorJobSummary {
  workshopJobId: string;
  vehicleNumber: string;
  vehicleModel: string | null;
  jobRef: string | null;
  jobStatus: string;
  quotationId: number | null;
  quotationStatus: string | null;
  statusLabel: string;
  releasedAt: string | null;
  updatedAt: string;
}

export const PAGE_SIZE = 50;
export const MAX_PAGE = 10_000;

type Row = Record<string, unknown>;

export const iso = (v: unknown): string | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
export const strOrNull = (v: unknown): string | null =>
  v == null || String(v).trim() === '' ? null : String(v);

/**
 * Shared FROM clause. `lo` = this vendor's latest ORIGINAL quotation on the
 * job, `pq` = this vendor's latest PENDING quotation (original or
 * supplementary), `ls` = this vendor's latest SUPPLEMENTARY quotation. Vehicle comes from the Prisma `vehicles` master the
 * workshop job points at (same as syncDetailingToWorkshop), with the linked
 * detailing row's plate as fallback; jobRef is the latest runner token's job_ref.
 */
export const VENDOR_JOB_FROM = `
  FROM workshop_jobs wj
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_detailing_jobs dj ON dj.id = wj.job_id
  OUTER APPLY (
    SELECT TOP 1 t.job_ref FROM fc_runner_tokens t
    WHERE t.job_id = wj.job_id AND t.job_ref IS NOT NULL
    ORDER BY t.created_at DESC
  ) rt
  OUTER APPLY (
    SELECT TOP 1 q.id, q.status, q.released_at, q.authorised_at, q.updated_at
    FROM quotations q
    WHERE q.workshop_job_id = wj.id AND q.vendor_id = @vendorId AND q.kind = 'ORIGINAL'
    ORDER BY q.id DESC
  ) lo
  OUTER APPLY (
    SELECT TOP 1 q.id, q.status, q.released_at, q.authorised_at, q.updated_at
    FROM quotations q
    WHERE q.workshop_job_id = wj.id AND q.vendor_id = @vendorId AND q.status = 'PENDING'
    ORDER BY q.id DESC
  ) pq
  OUTER APPLY (
    SELECT TOP 1 q.id, q.status, q.released_at, q.authorised_at, q.updated_at
    FROM quotations q
    WHERE q.workshop_job_id = wj.id AND q.vendor_id = @vendorId AND q.kind = 'SUPPLEMENTARY'
    ORDER BY q.id DESC
  ) ls
`;

const OPEN_JOB = `wj.status NOT IN ('COMPLETED', 'CANCELLED')`;
/** The latest supplementary was rejected / withdrawn: the vendor must act on it. */
const SUPP_NEEDS_VENDOR = `ls.status IN ('REJECTED', 'WITHDRAWN')`;

/** Bucket predicates — constants only, never built from input. Disjoint:
 *  a job waiting on a supplementary decision shows under PENDING only; an
 *  approved job whose latest supplementary was rejected/withdrawn is ACTION. */
export const BUCKET_WHERE: Readonly<Record<VendorBucket, string>> = {
  ACTION: `${OPEN_JOB} AND pq.id IS NULL AND (lo.status IN ('AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN')
    OR (lo.status = 'APPROVED' AND ${SUPP_NEEDS_VENDOR}))`,
  PENDING: `wj.status <> 'CANCELLED' AND pq.id IS NOT NULL`,
  AUTHORISED: `${OPEN_JOB} AND pq.id IS NULL AND lo.status = 'APPROVED' AND (ls.id IS NULL OR NOT (${SUPP_NEEDS_VENDOR}))`,
  HISTORY: `wj.status = 'COMPLETED'`,
};

const UPDATED_EXPR = `(SELECT MAX(x) FROM (VALUES (wj.updated_at), (lo.updated_at), (pq.updated_at), (ls.updated_at)) AS u(x))`;
const SUPP_NEEDS_VENDOR_STATUSES: ReadonlySet<string> = new Set(['REJECTED', 'WITHDRAWN']);

/** Which quotation the row is about: the pending one, else a supplementary needing the vendor, else the original. */
function focusOf(r: Row): 'pq' | 'ls' | 'lo' {
  if (r.pq_id != null) return 'pq';
  const suppNeedsVendor = r.ls_id != null && SUPP_NEEDS_VENDOR_STATUSES.has(String(r.ls_status ?? '').toUpperCase());
  return suppNeedsVendor && String(r.lo_status ?? '').toUpperCase() === 'APPROVED' ? 'ls' : 'lo';
}

export function toSummary(r: Row): VendorJobSummary {
  const focus = focusOf(r);
  const quotationId = r[`${focus}_id`] != null ? Number(r[`${focus}_id`]) : null;
  const quotationStatus = strOrNull(r[`${focus}_status`]);
  const authorisedAt = iso(r[`${focus}_authorised_at`]);
  const releasedAt = iso(r.lo_released_at) ?? iso(r.pq_released_at);
  return {
    workshopJobId: String(r.id),
    vehicleNumber: String(r.vehicle_number ?? ''),
    vehicleModel: strOrNull(r.vehicle_model),
    jobRef: strOrNull(r.job_ref),
    jobStatus: String(r.job_status ?? ''),
    quotationId,
    quotationStatus,
    statusLabel: quotationStatus ? vendorStatusLabel(quotationStatus, authorisedAt) : 'Not yet released',
    releasedAt,
    updatedAt: iso(r.updated) ?? new Date(0).toISOString(),
  };
}

export const SUMMARY_COLUMNS = `
  wj.id, wj.status AS job_status,
  COALESCE(v.vehicle_number, dj.vehicle_number) AS vehicle_number, v.model AS vehicle_model,
  rt.job_ref,
  lo.id AS lo_id, lo.status AS lo_status, lo.released_at AS lo_released_at, lo.authorised_at AS lo_authorised_at,
  pq.id AS pq_id, pq.status AS pq_status, pq.released_at AS pq_released_at, pq.authorised_at AS pq_authorised_at,
  ls.id AS ls_id, ls.status AS ls_status, ls.authorised_at AS ls_authorised_at,
  ${UPDATED_EXPR} AS updated
`;

export async function listVendorJobs(
  vendorId: string,
  opts: { bucket: VendorBucket; page: number },
): Promise<{ rows: VendorJobSummary[]; total: number }> {
  const where = BUCKET_WHERE[opts.bucket];
  if (!where) throw new Error(`unknown bucket ${String(opts.bucket)}`);
  const page = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number.isFinite(opts.page) ? opts.page : 1)));
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('off', sql.Int, (page - 1) * PAGE_SIZE)
    .query(`
      SELECT ${SUMMARY_COLUMNS}, COUNT(*) OVER() AS total_count
      ${VENDOR_JOB_FROM}
      WHERE wj.vendor_id = @vendorId AND ${where}
      ORDER BY updated DESC, wj.id DESC
      OFFSET @off ROWS FETCH NEXT ${PAGE_SIZE} ROWS ONLY
    `);
  const rows = (result.recordset as Row[]) ?? [];
  return { rows: rows.map(toSummary), total: rows.length > 0 ? Number(rows[0].total_count) || 0 : 0 };
}

export async function getVendorKpis(vendorId: string): Promise<{
  awaitingQuote: number;
  pendingApproval: number;
  authorised: number;
  avgApprovalHours: number | null;
}> {
  const pool = await getReadPool();
  const [counts, avg] = await Promise.all([
    pool
      .request()
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT
          SUM(CASE WHEN ${BUCKET_WHERE.ACTION} THEN 1 ELSE 0 END) AS awaiting_quote,
          SUM(CASE WHEN ${BUCKET_WHERE.PENDING} THEN 1 ELSE 0 END) AS pending_approval,
          SUM(CASE WHEN ${BUCKET_WHERE.AUTHORISED} THEN 1 ELSE 0 END) AS authorised
        ${VENDOR_JOB_FROM}
        WHERE wj.vendor_id = @vendorId
      `),
    pool
      .request()
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT AVG(CAST(DATEDIFF(MINUTE, q.submitted_at, q.authorised_at) AS FLOAT)) / 60.0 AS avg_hours
        FROM quotations q
        WHERE q.vendor_id = @vendorId
          AND q.submitted_at IS NOT NULL AND q.authorised_at IS NOT NULL
          AND q.authorised_at >= DATEADD(DAY, -90, GETDATE())
      `),
  ]);
  const c = ((counts.recordset as Row[]) ?? [])[0] ?? {};
  const a = ((avg.recordset as Row[]) ?? [])[0]?.avg_hours;
  const n = (v: unknown) => Number(v) || 0;
  const hours = a == null ? null : Number(a);
  return {
    awaitingQuote: n(c.awaiting_quote),
    pendingApproval: n(c.pending_approval),
    authorised: n(c.authorised),
    avgApprovalHours: hours != null && Number.isFinite(hours) ? Math.round(hours * 10) / 10 : null,
  };
}
