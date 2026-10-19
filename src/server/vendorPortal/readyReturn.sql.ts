// SQL steps of the vendor "Ready to Return" (Task 2.11). Every statement is
// scoped by vendor_id (directly or through workshop_jobs.vendor_id) and every
// value is a bound parameter; the only interpolated fragment is the lane-rank
// SET clause, built from constants (laneOrder.ts). Lock order
// (lifecycle.lock.ts): the caller holds the job app lock; in the transaction
// the ORIGINAL quotation row is locked first, then workshop_jobs, and
// fc_detailing_jobs is written last.
import { sql } from '@/lib/db';
import { laneRankMoveSetIfKnown } from '@/server/detailing/laneOrder';
import type { Exec } from './lifecycle.sql';

type Row = Record<string, unknown>;
const rows = (r: { recordset?: unknown }): Row[] => (r.recordset as Row[] | undefined) ?? [];
const isoOrNull = (v: unknown): string | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export interface ReadyReturnScope {
  detailingJobId: string | null;
  completedAt: string | null;
  vendorName: string;
}

/** Job link, completion stamp and vendor name for this vendor's job; null when not theirs. */
export async function readReadyReturnScope(exec: Exec, vendorId: string, workshopJobId: string): Promise<ReadyReturnScope | null> {
  const row = rows(
    await exec()
      .input('jobId', sql.NVarChar(100), workshopJobId)
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT wj.job_id, wj.completed_at, fv.name AS vendor_name
        FROM workshop_jobs wj
        LEFT JOIN fc_vendors fv ON fv.id = wj.vendor_id
        WHERE wj.id = @jobId AND wj.vendor_id = @vendorId
      `),
  )[0];
  if (!row) return null;
  const jobId = row.job_id == null || String(row.job_id).trim() === '' ? null : String(row.job_id);
  return { detailingJobId: jobId, completedAt: isoOrNull(row.completed_at), vendorName: String(row.vendor_name ?? '').trim() };
}

/** Workshop job → COMPLETED (vendor-scoped, open jobs only). Returns the stamp, or null when nothing changed. */
export async function completeWorkshopJob(tx: sql.Transaction, vendorId: string, workshopJobId: string): Promise<string | null> {
  const r = await new sql.Request(tx)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      UPDATE workshop_jobs
      SET status = 'COMPLETED', completed_at = GETDATE(), updated_at = GETDATE()
      OUTPUT INSERTED.completed_at
      WHERE id = @jobId AND vendor_id = @vendorId AND status NOT IN ('COMPLETED', 'CANCELLED')
    `);
  const row = rows(r)[0];
  return row ? (isoOrNull(row.completed_at) ?? new Date().toISOString()) : null;
}

/**
 * Linked planner job → READY_RETURN, exactly as the web PATCH does it
 * (src/app/api/detailing/route.ts): stamps ready_return_at and moves the lane
 * rank (laneRankOnMoveSql via the no-DDL IfKnown variant, since this runs in
 * a transaction). Only from WORKSHOP — a job the CCE already advanced is left
 * alone. Returns the plate when a row changed, else null.
 */
export async function markDetailingReadyReturn(
  tx: sql.Transaction,
  detailingJobId: string,
): Promise<{ vehicleNumber: string | null } | null> {
  const r = await new sql.Request(tx)
    .input('did', sql.VarChar(100), detailingJobId)
    .query(`
      UPDATE fc_detailing_jobs
      SET status = 'READY_RETURN', ready_return_at = GETDATE(), updated_at = GETDATE()${laneRankMoveSetIfKnown({ status: "'READY_RETURN'" })}
      OUTPUT INSERTED.vehicle_number
      WHERE id = @did AND UPPER(ISNULL(status, '')) = 'WORKSHOP'
    `);
  const row = rows(r)[0];
  if (!row) return null;
  const plate = row.vehicle_number == null || String(row.vehicle_number).trim() === '' ? null : String(row.vehicle_number).trim();
  return { vehicleNumber: plate };
}

/** Estimated ready date on this vendor's APPROVED ORIGINAL (no revision bump). Returns rows affected. */
export async function writeEstimatedReady(
  tx: sql.Transaction,
  args: { quotationId: number; vendorId: string; revision: number | null; date: string | null },
): Promise<number> {
  const req = new sql.Request(tx)
    .input('id', sql.Int, args.quotationId)
    .input('vendorId', sql.NVarChar(100), args.vendorId)
    .input('d', sql.VarChar(10), args.date);
  if (args.revision != null) req.input('rev', sql.Int, args.revision);
  const r = await req.query(`
    UPDATE quotations
    SET estimated_ready_at = CASE WHEN @d IS NULL THEN NULL ELSE CAST(@d AS DATETIME2) END, updated_at = GETDATE()
    WHERE id = @id AND vendor_id = @vendorId AND kind = 'ORIGINAL' AND status = 'APPROVED'
      ${args.revision != null ? 'AND revision = @rev' : ''}
  `);
  return r.rowsAffected?.[0] ?? 0;
}
