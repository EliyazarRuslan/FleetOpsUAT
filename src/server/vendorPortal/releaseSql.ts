// SQL steps of releasing a workshop job to its vendor (Task 2.8). Every
// function runs on the caller's transaction; every value is a bound parameter.
// Lock order (lifecycle.lock.ts): the caller holds the job app lock; inside the
// transaction only the ORIGINAL quotation row is UPDLOCKed, and the
// workshop_jobs row is written last.
import { sql } from '@/lib/db';
import { rows, strOrNull } from './sqlRows';
import { QUOTATION_INSERT_COLUMNS, insertedId, quotationHeaderRequest } from './quotationInsert';

export interface WorkshopJobRow {
  id: string;
  vendorId: string | null;
  workshopName: string | null;
  workOrderNumber: string | null;
  vehicleNumber: string | null;
  customerName: string | null;
}

export interface JobOriginalQuotation {
  id: number;
  status: string;
  vendorId: string | null;
}

export interface WorkshopVendorRow {
  id: string;
  name: string;
}

/** The workshop job (no row lock — the job app lock serialises writers); null when missing. */
export async function readWorkshopJob(tx: sql.Transaction, workshopJobId: string): Promise<WorkshopJobRow | null> {
  const r = await new sql.Request(tx)
    .input('id', sql.NVarChar(100), workshopJobId)
    .query(`
      SELECT wj.id, wj.vendor_id, wj.workshop_name, wj.work_order_number, v.vehicle_number, v.customer_name
      FROM workshop_jobs wj
      LEFT JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE wj.id = @id
    `);
  const row = rows(r)[0];
  if (!row) return null;
  return {
    id: String(row.id),
    vendorId: strOrNull(row.vendor_id),
    workshopName: strOrNull(row.workshop_name),
    workOrderNumber: strOrNull(row.work_order_number),
    vehicleNumber: strOrNull(row.vehicle_number),
    customerName: strOrNull(row.customer_name),
  };
}

/**
 * The job's ORIGINAL quotation (latest, any status — a WITHDRAWN one is still
 * the job's original and is reused, never duplicated) with its row UPDLOCKed;
 * null when none. Found by a plain read (no range lock — the job app lock
 * prevents a concurrent ORIGINAL insert), then that one row is locked and
 * re-checked.
 */
export async function findJobOriginal(tx: sql.Transaction, workshopJobId: string): Promise<JobOriginalQuotation | null> {
  const found = await new sql.Request(tx)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .query(`
      SELECT TOP 1 q.id
      FROM quotations q
      WHERE q.workshop_job_id = @jobId AND q.kind = 'ORIGINAL'
      ORDER BY q.id DESC
    `);
  const id = Number(rows(found)[0]?.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const r = await new sql.Request(tx)
    .input('id', sql.Int, id)
    .query(`
      SELECT q.id, q.status, q.vendor_id
      FROM quotations q WITH (UPDLOCK, ROWLOCK)
      WHERE q.id = @id AND q.kind = 'ORIGINAL'
    `);
  const row = rows(r)[0];
  if (!row) return null;
  return { id: Number(row.id), status: String(row.status), vendorId: strOrNull(row.vendor_id) };
}

export async function activeWorkshopVendors(tx: sql.Transaction): Promise<WorkshopVendorRow[]> {
  const r = await new sql.Request(tx).query(
    `SELECT id, name FROM fc_vendors WHERE active = 1 AND vendor_type = 'WORKSHOP'`,
  );
  return rows(r).map((row) => ({ id: String(row.id), name: String(row.name ?? '') }));
}

export async function setJobVendor(tx: sql.Transaction, workshopJobId: string, vendorId: string): Promise<void> {
  await new sql.Request(tx)
    .input('id', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query('UPDATE workshop_jobs SET vendor_id = @vendorId, updated_at = GETDATE() WHERE id = @id');
}

export async function setQuotationVendor(tx: sql.Transaction, quotationId: number, vendorId: string): Promise<void> {
  await new sql.Request(tx)
    .input('id', sql.Int, quotationId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    // A draft belongs to the vendor who typed it — never hand it to another vendor.
    .query(`
      UPDATE quotations
      SET draft_json = CASE WHEN vendor_id = @vendorId THEN draft_json ELSE NULL END,
          vendor_id = @vendorId, updated_at = GETDATE()
      WHERE id = @id AND status = 'AWAITING_VENDOR'
    `);
}

/**
 * Hand a WITHDRAWN ORIGINAL to another vendor: back to AWAITING_VENDOR as an
 * empty quote (lines, totals, notes, PDF and draft of the previous vendor are
 * cleared — they never reach the new vendor), revision bumped so any stale
 * vendor tab is refused. No revision row: those record vendor actions only.
 * Returns rows affected.
 */
export async function repointWithdrawnOriginal(tx: sql.Transaction, quotationId: number, vendorId: string): Promise<number> {
  await new sql.Request(tx)
    .input('id', sql.Int, quotationId)
    .query('DELETE FROM quotation_items WHERE quotation_id = @id');
  const r = await new sql.Request(tx)
    .input('id', sql.Int, quotationId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      UPDATE quotations
      SET vendor_id = @vendorId, status = 'AWAITING_VENDOR', revision = revision + 1, draft_json = NULL,
          subtotal = 0, tax_amount = 0, total_amount = 0, notes = NULL, rejection_reason = NULL, pdf_url = NULL,
          submitted_at = NULL, withdrawn_at = NULL, updated_at = GETDATE()
      WHERE id = @id AND kind = 'ORIGINAL' AND status = 'WITHDRAWN'
    `);
  return r.rowsAffected?.[0] ?? 0;
}

/** Empty AWAITING_VENDOR ORIGINAL quotation (no lines, totals 0); shared column set: quotationInsert.ts. */
export async function insertAwaitingQuotation(
  tx: sql.Transaction,
  job: WorkshopJobRow,
  vendorId: string,
  releasedBy: number | null,
): Promise<number> {
  const r = await quotationHeaderRequest(tx, job, vendorId, releasedBy).query(`
    INSERT INTO quotations (${QUOTATION_INSERT_COLUMNS})
    OUTPUT INSERTED.id
    VALUES (
      @ref, @jobId, @woNum, @regno, @customer,
      0, 0, 0, 'AWAITING_VENDOR', NULL, @releasedBy, GETDATE(), GETDATE(),
      @vendorId, 'ORIGINAL', 1, @releasedBy, GETDATE(), NULL
    )
  `);
  return insertedId(r, 'Quotation insert returned no id');
}
