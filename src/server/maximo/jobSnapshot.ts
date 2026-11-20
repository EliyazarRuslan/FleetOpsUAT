// Reads one workshop job with its approved quotations for the work-order sync.
// Money crosses as decimal text (never a float); the signature and the sums
// come from the database in the same statement as the rows they describe.
import { getReadPool, sql } from '@/lib/db';
import type { ApprovedQuotation, JobSnapshot } from '@/lib/maximo/types';
import { approvedSignatureSql } from './signature';

const money = (column: string): string => `CONVERT(VARCHAR(24), CAST(${column} AS DECIMAL(12,2)))`;

const JOB_SQL = `
  SELECT wj.workshop_name, fv.name AS vendor_name, v.vehicle_number, wj.work_order_number,
         wj.repair_type, wj.status, wj.mileage_in
  FROM workshop_jobs wj
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_vendors fv ON fv.id = wj.vendor_id
  WHERE wj.id = @id`;

const QUOTATIONS_SQL = `
  SELECT q.id, q.quotation_ref, q.kind, q.approved_at,
         ${money('q.subtotal')} AS subtotal,
         ${money('q.tax_amount')} AS tax_amount,
         ${money('q.total_amount')} AS total_amount,
         ${approvedSignatureSql('window')} AS sig,
         CONVERT(VARCHAR(24), CAST(SUM(q.subtotal) OVER () AS DECIMAL(14,2))) AS sum_subtotal,
         CONVERT(VARCHAR(24), CAST(SUM(q.total_amount) OVER () AS DECIMAL(14,2))) AS sum_total
  FROM quotations q
  WHERE q.workshop_job_id = @id AND q.status = 'APPROVED'
  ORDER BY q.approved_at, q.id`;

type Row = Record<string, unknown>;

const text = (v: unknown): string => (v == null ? '' : String(v));

function toQuotation(r: Row): ApprovedQuotation {
  return {
    id: Number(r.id),
    ref: text(r.quotation_ref),
    kind: text(r.kind).toLowerCase() === 'supplementary' ? 'SUPPLEMENTARY' : 'ORIGINAL',
    subtotal: text(r.subtotal),
    tax: text(r.tax_amount),
    total: text(r.total_amount),
    approvedAt: r.approved_at instanceof Date ? r.approved_at : null,
  };
}

export async function loadJobSnapshot(workshopJobId: string): Promise<JobSnapshot | null> {
  const pool = await getReadPool();
  const jobRes = await pool.request().input('id', sql.NVarChar(100), workshopJobId).query<Row>(JOB_SQL);
  const job = jobRes.recordset[0];
  if (!job) return null;

  const qRes = await pool.request().input('id', sql.NVarChar(100), workshopJobId).query<Row>(QUOTATIONS_SQL);
  const rows = qRes.recordset;
  const first = rows[0];
  const wo = text(job.work_order_number).trim();

  return {
    workshopJobId,
    plate: job.vehicle_number == null ? null : text(job.vehicle_number),
    workshopName: text(job.workshop_name),
    vendorName: job.vendor_name == null ? null : text(job.vendor_name),
    repairType: text(job.repair_type),
    jobStatus: text(job.status),
    mileageIn: job.mileage_in == null ? null : Number(job.mileage_in),
    existingWoNumber: wo === '' ? null : wo,
    approved: rows.map(toQuotation),
    sig: first ? text(first.sig) : null,
    subtotal: first ? text(first.sum_subtotal) : null,
    total: first ? text(first.sum_total) : null,
  };
}
